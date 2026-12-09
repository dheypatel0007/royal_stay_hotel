process.env.NODE_ENV = 'test';
process.env.DB_MODE = 'local';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const { DATA_DIR } = require('../src/db/localStore');
const { connectDatabase } = require('../src/db/connection');
const { seedIfEmpty } = require('../src/seed');
const { createApp } = require('../src/app');
const { toISTDateISO } = require('../src/utils/istTime');
const ActivityLog = require('../src/models/ActivityLog');
const Customer = require('../src/models/Customer');
const CustomerDocument = require('../src/models/CustomerDocument');
const Booking = require('../src/models/Booking');
const Transaction = require('../src/models/Transaction');
const Invoice = require('../src/models/Invoice');

const PRIVATE_VAULT_DIR = path.join(__dirname, '../private_vault');
const PRIMARY_BACKUP_DIR = path.join(__dirname, '../private_backups');
const SECONDARY_BACKUP_DIR = path.join(__dirname, '../private_backups_secondary');

let server;
let baseUrl;
let adminToken;
let receptionToken;
let accountantToken;
let housekeepingToken;

async function req(urlPath, { method = 'GET', token = '', body = null } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body && !(body instanceof FormData) ? JSON.stringify(body) : body,
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, data };
}

describe('ROYAL STAY HOTEL — Permanent Storage, Document Vault, Exports & Encrypted Backups', () => {
  before(async () => {
    for (const dir of [DATA_DIR, PRIVATE_VAULT_DIR, PRIMARY_BACKUP_DIR, SECONDARY_BACKUP_DIR]) {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    await connectDatabase();
    await seedIfEmpty();
    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const [adminL, recL, hkL, accL] = await Promise.all([
      req('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } }),
      req('/api/auth/login', { method: 'POST', body: { username: 'reception', password: 'admin123' } }),
      req('/api/auth/login', { method: 'POST', body: { username: 'housekeep', password: 'admin123' } }),
      req('/api/auth/login', { method: 'POST', body: { username: 'account', password: 'admin123' } }),
    ]);
    adminToken = adminL.data.token;
    receptionToken = recL.data.token;
    housekeepingToken = hkL.data.token;
    accountantToken = accL.data.token;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('1. Enforces ID proof validation, UIDAI Aadhaar compliance, biometric rejection & Admin exception audit', async () => {
    const baseCust = {
      fullName: 'Rohan Joshi',
      mobile: '9876543210',
      address: '10 MG Road',
      city: 'Pune',
      state: 'Maharashtra',
      pinCode: '411001',
      nationality: 'Indian',
    };

    // Biometric field strictly rejected (400)
    const bioRes = await req('/api/customers', {
      method: 'POST',
      token: receptionToken,
      body: { ...baseCust, idProofType: 'PAN Card', idProofNumber: 'ABCDE1234F', fingerprint: 'base64-bio' },
    });
    assert.equal(bioRes.status, 400);

    // Missing ID proof number -> 400
    const missingId = await req('/api/customers', {
      method: 'POST',
      token: receptionToken,
      body: { ...baseCust, idProofType: 'Aadhaar Card', idProofNumber: '' },
    });
    assert.equal(missingId.status, 400);

    // Invalid Aadhaar (wrong length, alphabets, all zeros) -> 400
    for (const bad of ['12345', '1234ABCD9012', '000000000000']) {
      const r = await req('/api/customers', {
        method: 'POST',
        token: receptionToken,
        body: { ...baseCust, idProofType: 'Aadhaar Card', idProofNumber: bad },
      });
      assert.equal(r.status, 400, `Aadhaar "${bad}" should fail`);
    }

    // Aadhaar photocopy upload without legal authorization -> 400
    const aadhaarFd = new FormData();
    Object.entries(baseCust).forEach(([k, v]) => aadhaarFd.append(k, v));
    aadhaarFd.append('idProofType', 'Aadhaar Card');
    aadhaarFd.append('idProofNumber', 'XXXX-XXXX-0123');
    aadhaarFd.append('idDocument', new Blob([Buffer.from('aadhaar-scan')], { type: 'image/png' }), 'aadhaar.png');
    const aadhaarScanBlock = await req('/api/customers', { method: 'POST', token: receptionToken, body: aadhaarFd });
    assert.equal(aadhaarScanBlock.status, 400);

    // Valid Masked Aadhaar / 12-digit -> 201, generates customerCode CUST-..., and stores Masked Aadhaar (never raw unmasked)
    const okAadhaar = await req('/api/customers', {
      method: 'POST',
      token: receptionToken,
      body: { ...baseCust, idProofType: 'Aadhaar Card', idProofNumber: '2345 6789-0123' },
    });
    assert.equal(okAadhaar.status, 201);
    assert.match(okAadhaar.data.customerCode, /^CUST-\d{8}-\d{4}$/);
    assert.equal(okAadhaar.data.idProofNumber, undefined);
    assert.equal(okAadhaar.data.idProofNumberMasked, 'XXXX-XXXX-0123');

    // Invalid PAN -> 400; Valid PAN -> 201
    assert.equal(
      (await req('/api/customers', { method: 'POST', token: receptionToken, body: { ...baseCust, idProofType: 'PAN Card', idProofNumber: 'BADPAN' } })).status,
      400
    );
    assert.equal(
      (await req('/api/customers', { method: 'POST', token: receptionToken, body: { ...baseCust, idProofType: 'PAN Card', idProofNumber: 'abcde1234f' } })).status,
      201
    );

    // Valid Passport, Driving Licence, Voter ID, Other Government ID
    assert.equal(
      (await req('/api/customers', { method: 'POST', token: receptionToken, body: { ...baseCust, idProofType: 'Passport', idProofNumber: 'P9876543' } })).status,
      201
    );
    assert.equal(
      (await req('/api/customers', { method: 'POST', token: receptionToken, body: { ...baseCust, idProofType: 'Driving Licence', idProofNumber: 'GJ01 20190045123' } })).status,
      201
    );
    assert.equal(
      (await req('/api/customers', { method: 'POST', token: receptionToken, body: { ...baseCust, idProofType: 'Voter ID', idProofNumber: 'ABC1234567' } })).status,
      201
    );
    assert.equal(
      (await req('/api/customers', { method: 'POST', token: receptionToken, body: { ...baseCust, idProofType: 'Other Government ID', idProofNumber: 'GOV-998811' } })).status,
      201
    );

    // Receptionist CANNOT use Admin Exception
    const recExc = await req('/api/customers', {
      method: 'POST',
      token: receptionToken,
      body: { ...baseCust, idProofType: 'Passport', idProofNumber: 'TEMP-99', adminException: true, exceptionReason: 'Trying' },
    });
    assert.equal(recExc.status, 400);

    // Admin CAN approve exception with reason -> logged in activityLogs
    const adminExc = await req('/api/customers', {
      method: 'POST',
      token: adminToken,
      body: {
        ...baseCust,
        fullName: 'Diplomat Guest',
        idProofType: 'Other Government ID',
        idProofNumber: 'DIP99',
        adminException: true,
        exceptionReason: 'Diplomatic pass verified by manager',
      },
    });
    assert.equal(adminExc.status, 201);
    const logs = await ActivityLog.find({ action: 'ADMIN_ID_PROOF_EXCEPTION' });
    assert.ok(logs.length >= 1);
  });

  it('2. Tests Booking -> Check-In -> Room Change -> Advance -> Check-Out -> Reception Register, Encrypted Vault & ID Proof Records', async () => {
    const roomsRes = await req('/api/rooms', { token: receptionToken });
    assert.equal(roomsRes.data.length, 12);
    const room101 = roomsRes.data.find((r) => r.roomNumber === '101');
    const room102 = roomsRes.data.find((r) => r.roomNumber === '102');

    // Upload permitted ID proof (PAN Card PNG) via FormData -> stored encrypted in private_vault
    const plainBytes = Buffer.from('MEERA-NAIR-PAN-SCAN-SECRET-PAYLOAD');
    const fd = new FormData();
    fd.append('fullName', 'Meera Nair');
    fd.append('mobile', '9811223344');
    fd.append('address', '55 Marine Drive');
    fd.append('city', 'Kochi');
    fd.append('state', 'Kerala');
    fd.append('pinCode', '682001');
    fd.append('nationality', 'Indian');
    fd.append('idProofType', 'PAN Card');
    fd.append('idProofNumber', 'MNOPQ4321K');
    fd.append('consentObtained', 'true');
    fd.append('idDocument', new Blob([plainBytes], { type: 'image/png' }), 'meera-pan.png');

    const custRes = await req('/api/customers', { method: 'POST', token: receptionToken, body: fd });
    assert.equal(custRes.status, 201);
    const custId = custRes.data._id;

    const tomorrowISO = toISTDateISO(new Date(Date.now() + 86400000));
    const day3ISO = toISTDateISO(new Date(Date.now() + 3 * 86400000));

    // Create Reservation with 1200 advance
    const bookRes = await req('/api/bookings', {
      method: 'POST',
      token: receptionToken,
      body: {
        bookingType: 'Reservation',
        customerId: custId,
        roomId: room101._id,
        checkInDate: tomorrowISO,
        expectedCheckOutDate: day3ISO,
        checkInTimeStr: '12:00',
        expectedCheckOutTimeStr: '11:00',
        adults: 2,
        children: 1,
        advanceAmount: 1200,
        paymentMethod: 'UPI',
        referenceNumber: 'UPI-MEERA-1',
      },
    });
    assert.equal(bookRes.status, 201);
    const bookingId = bookRes.data._id;
    const bookingCode = bookRes.data.bookingCode;

    // Check-in
    const ciRes = await req(`/api/bookings/${bookingId}/check-in`, {
      method: 'POST',
      token: receptionToken,
      body: { checkInTimeStr: '12:20' },
    });
    assert.equal(ciRes.status, 200);

    // Room Change from 101 to 102 (must preserve customer ID proof link!)
    const chgRes = await req(`/api/bookings/${bookingId}/change-room`, {
      method: 'POST',
      token: receptionToken,
      body: { newRoomId: room102._id },
    });
    assert.equal(chgRes.status, 200);
    assert.equal(chgRes.data.roomNumber, '102');

    // Reception Register must show 1 non-duplicate row for bookingCode with Room 102, Guests 2A + 1C, ID Proof Type PAN Card
    const regBeforeOut = await req(`/api/reports/reception-register?q=${bookingCode}`, { token: receptionToken });
    assert.equal(regBeforeOut.status, 200);
    assert.equal(regBeforeOut.data.length, 1);
    assert.equal(regBeforeOut.data[0].roomNumber, '102');
    assert.equal(regBeforeOut.data[0].idProofType, 'PAN Card');
    assert.equal(regBeforeOut.data[0].guestsSummary, '2A + 1C');
    assert.equal(regBeforeOut.data[0].advancePaid, 1200);

    // Complete Check-Out
    const coRes = await req(`/api/bookings/${bookingId}/check-out`, {
      method: 'POST',
      token: receptionToken,
      body: { collectAmount: chgRes.data.remainingAmount, paymentMethod: 'Cash' },
    });
    assert.equal(coRes.status, 200);
    const invoiceNumber = coRes.data.invoice.invoiceNumber;

    // Search Reception Register by Invoice Number -> finds updated Checked-Out entry with balance 0
    const regByInv = await req(`/api/reports/reception-register?q=${invoiceNumber}`, { token: receptionToken });
    assert.equal(regByInv.status, 200);
    assert.equal(regByInv.data.length, 1);
    assert.equal(regByInv.data[0].bookingStatus, 'Checked-Out');
    assert.equal(regByInv.data[0].remainingAmount, 0);
    assert.notEqual(regByInv.data[0].actualCheckOutStr, '-');

    // ID Proof Records MUST still have Meera Nair connected to Room 102 & Checked-Out booking + Uploaded Document accessible by Receptionist, blocked for Accountant
    const idRecs = await req('/api/customers/id-proof-records?range=all&q=MNOPQ4321K', { token: receptionToken });
    assert.equal(idRecs.status, 200);
    assert.equal(idRecs.data.records.length, 1);
    assert.equal(idRecs.data.records[0].customerName, 'Meera Nair');
    assert.equal(idRecs.data.records[0].roomNumber, '102');
    assert.equal(idRecs.data.records[0].documentStatus, 'Uploaded');

    const docOk = await req(`/api/customers/${custId}/document`, { token: receptionToken });
    assert.equal(docOk.status, 200);
    assert.equal(docOk.data.toString(), plainBytes.toString());

    const docDenied = await req(`/api/customers/${custId}/document`, { token: accountantToken });
    assert.equal(docDenied.status, 403);

    // Customer profile includes roomHistory, invoices, payments, and documents
    const detail = await req(`/api/customers/${custId}`, { token: receptionToken });
    assert.equal(detail.status, 200);
    assert.ok(detail.data.bookings.length >= 1);
    assert.ok(detail.data.invoices.length >= 1);
    assert.ok(detail.data.documents.length >= 1);
    assert.ok(detail.data.roomHistory.some((r) => r.roomNumber === '102'));

    // Clean up room 101 & 102 housekeeping
    await req(`/api/rooms/${room101._id}/housekeeping`, { method: 'PATCH', token: housekeepingToken, body: { housekeepingStatus: 'Clean' } });
    await req(`/api/rooms/${room102._id}/housekeeping`, { method: 'PATCH', token: housekeepingToken, body: { housekeepingStatus: 'Clean' } });
  });

  it('3. Verifies long-term ID Proof date filters (30d, 2y, custom) across historical records', async () => {
    const oldDate = new Date(Date.now() - 400 * 86400000);
    const oldCust = await Customer.create({
      customerCode: 'CUST-20251101-0099',
      fullName: 'Arvind Menon',
      mobile: '9800112233',
      address: '14 MG Marg',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '560001',
      nationality: 'Indian',
      idProofType: 'PAN Card',
      idProofNumber: 'ABCDE9999K',
      createdAt: oldDate,
    });
    const rooms = await req('/api/rooms', { token: receptionToken });
    await Booking.create({
      bookingCode: 'BK-20251101-0001',
      bookingType: 'Reservation',
      customerId: oldCust._id,
      roomId: rooms.data[3]._id,
      roomNumber: '104',
      roomType: 'Deluxe',
      checkInDate: oldDate,
      expectedCheckOutDate: new Date(oldDate.getTime() + 86400000),
      actualCheckOutAt: new Date(oldDate.getTime() + 86400000),
      nights: 1,
      roomRatePerNight: 2500,
      roomCharges: 2500,
      totalAmount: 2500,
      paidAmount: 2500,
      remainingAmount: 0,
      paymentStatus: 'Paid',
      status: 'Checked-Out',
    });

    const r30 = await req('/api/customers/id-proof-records?range=30d&q=Arvind', { token: receptionToken });
    assert.equal(r30.data.records.length, 0);

    const r2y = await req('/api/customers/id-proof-records?range=2y&q=Arvind', { token: receptionToken });
    assert.equal(r2y.data.records.length, 1);
    assert.equal(r2y.data.records[0].idProofNumberMasked, 'XXXXXX999K');

    const oldISO = toISTDateISO(oldDate);
    const rCustom = await req(`/api/customers/id-proof-records?range=custom&startDate=${oldISO}&endDate=${oldISO}`, {
      token: receptionToken,
    });
    assert.ok(rCustom.data.records.some((r) => r.bookingCode === 'BK-20251101-0001'));
  });

  it('4. Verifies Customer Document Vault encryption at rest, signed temporary streaming, verification, data-requests & legal delete', async () => {
    const listRes = await req('/api/documents?q=Meera', { token: adminToken });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.data.documents.length >= 1);
    const vaultDoc = listRes.data.documents[0];

    // Check raw file on disk in private_vault is encrypted (does NOT contain plaintext)
    const docMeta = await CustomerDocument.findById(vaultDoc._id);
    const encFile = path.join(PRIVATE_VAULT_DIR, path.basename(docMeta.storageReference));
    assert.ok(fs.existsSync(encFile), 'Encrypted file must exist in private_vault');
    const rawDiskText = fs.readFileSync(encFile).toString('utf8');
    assert.ok(!rawDiskText.includes('MEERA-NAIR-PAN-SCAN-SECRET-PAYLOAD'), 'Plaintext document bytes must never appear unencrypted on disk');

    // Verify document status (Pending -> Verified)
    const verifyRes = await req(`/api/documents/${vaultDoc._id}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { verificationStatus: 'Verified' },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.verificationStatus, 'Verified');

    // Accountant denied signed URL (403); Admin gets short-lived signed URL -> streams decrypted bytes
    const deniedSigned = await req(`/api/documents/${vaultDoc._id}/signed-url`, {
      method: 'POST',
      token: accountantToken,
      body: { download: false },
    });
    assert.equal(deniedSigned.status, 403);

    const signedRes = await req(`/api/documents/${vaultDoc._id}/signed-url`, {
      method: 'POST',
      token: adminToken,
      body: { download: false },
    });
    assert.equal(signedRes.status, 200);
    assert.ok(signedRes.data.url.includes('sig='));

    const streamRes = await req(signedRes.data.url);
    assert.equal(streamRes.status, 200);
    assert.equal(streamRes.data.toString(), 'MEERA-NAIR-PAN-SCAN-SECRET-PAYLOAD');

    // Invalid signature rejected (401)
    const badStream = await req(`/api/documents/${vaultDoc._id}/stream?sig=tampered.sig`);
    assert.equal(badStream.status, 401);

    // Log a customer Data Access Request
    const drRes = await req(`/api/customers/${vaultDoc.customerId}/data-request`, {
      method: 'POST',
      token: adminToken,
      body: { requestType: 'Access', notes: 'Customer requested copy of stay and document metadata' },
    });
    assert.equal(drRes.status, 200);

    // Upload a temporary extra document and test Admin legal delete with audit reason
    const tmpFd = new FormData();
    tmpFd.append('customerId', vaultDoc.customerId);
    tmpFd.append('documentType', 'Passport');
    tmpFd.append('consentObtained', 'true');
    tmpFd.append('document', new Blob([Buffer.from('TEMP-PASSPORT-DELETE-TEST')], { type: 'application/pdf' }), 'temp.pdf');
    const upRes = await req('/api/documents', { method: 'POST', token: receptionToken, body: tmpFd });
    assert.equal(upRes.status, 201);
    const tmpDocId = upRes.data._id;

    // Missing reason rejected (400)
    const delNoReason = await req(`/api/documents/${tmpDocId}`, { method: 'DELETE', token: adminToken, body: {} });
    assert.equal(delNoReason.status, 400);

    const delOk = await req(`/api/documents/${tmpDocId}`, {
      method: 'DELETE',
      token: adminToken,
      body: { reason: 'Customer withdrew consent for passport copy' },
    });
    assert.equal(delOk.status, 200);
    const delAudit = await ActivityLog.find({ action: 'DELETE_VAULT_DOCUMENT' });
    assert.ok(delAudit.length >= 1);
  });

  it('5. Verifies multi-format Data Exports (Excel, CSV, PDF) across all 6 datasets with default ID masking', async () => {
    const datasets = ['customers', 'bookings', 'reception-register', 'payments', 'invoices', 'expenses'];
    for (const ds of datasets) {
      const csvRes = await req(`/api/exports/${ds}/csv`, { token: adminToken });
      assert.equal(csvRes.status, 200, `${ds} csv should succeed`);
      const xlsRes = await req(`/api/exports/${ds}/excel`, { token: adminToken });
      assert.equal(xlsRes.status, 200, `${ds} excel should succeed`);
      assert.equal(xlsRes.data.subarray(0, 2).toString(), 'PK');
      const pdfRes = await req(`/api/exports/${ds}/pdf`, { token: adminToken });
      assert.equal(pdfRes.status, 200, `${ds} pdf should succeed`);
      assert.equal(pdfRes.data.subarray(0, 5).toString(), '%PDF-');
    }

    // Non-admin cannot export Customer Records (403); default ADMIN CSV export must mask PAN (MNOPQ4321K -> XXXXXX321K)
    const deniedCustExport = await req('/api/exports/customers/csv', { token: receptionToken });
    assert.equal(deniedCustExport.status, 403);
    const maskedCsv = (await req('/api/exports/customers/csv', { token: adminToken })).data.toString('utf8');
    assert.ok(maskedCsv.includes('XXXXXX321K'));
    assert.ok(!maskedCsv.includes('MNOPQ4321K'));

    // Accountant cannot request sensitive export (403)
    const accSensitiveDenied = await req('/api/exports/bookings/csv?includeSensitive=true', { token: accountantToken });
    assert.equal(accSensitiveDenied.status, 403);

    // Admin unmasked export works and logs EXPORT_SENSITIVE_DATA
    const unmaskedCsv = (await req('/api/exports/customers/csv?includeSensitive=true', { token: adminToken })).data.toString('utf8');
    assert.ok(unmaskedCsv.includes('MNOPQ4321K'));
    const exportLogs = await ActivityLog.find({ action: 'EXPORT_SENSITIVE_DATA' });
    assert.ok(exportLogs.length >= 1);
  });

  it('6. Creates encrypted primary + secondary backup, wipes records & restores everything with document vault integrity', async () => {
    // 1. Create backup now
    const createRes = await req('/api/backups', { method: 'POST', token: adminToken });
    assert.equal(createRes.status, 201);
    const backup = createRes.data;
    assert.ok(fs.existsSync(backup.primaryPath), 'Primary encrypted backup file must exist');
    assert.ok(fs.existsSync(backup.secondaryPath), 'Secondary encrypted backup file must exist');

    const beforeCustomers = (await Customer.find({})).length;
    const beforeBookings = (await Booking.find({})).length;
    const beforeTxns = (await Transaction.find({})).length;
    const beforeInvoices = (await Invoice.find({})).length;
    const beforeDocs = (await CustomerDocument.find({ isDeleted: { $ne: true } })).length;
    assert.ok(beforeCustomers >= 5 && beforeBookings >= 2 && beforeTxns >= 1 && beforeInvoices >= 1 && beforeDocs >= 1);

    // 2. Simulate data loss (clear customers, bookings, transactions, invoices, documents & vault files)
    await Customer.deleteMany({});
    await Booking.deleteMany({});
    await Transaction.deleteMany({});
    await Invoice.deleteMany({});
    await CustomerDocument.deleteMany({});
    if (fs.existsSync(PRIVATE_VAULT_DIR)) {
      fs.rmSync(PRIVATE_VAULT_DIR, { recursive: true, force: true });
    }
    assert.equal((await Customer.find({})).length, 0);

    // Restore without confirm=true rejected (400)
    const noConfirm = await req(`/api/backups/${backup._id}/restore`, {
      method: 'POST',
      token: adminToken,
      body: { confirm: false },
    });
    assert.equal(noConfirm.status, 400);

    // 3. Restore backup with Admin confirmation
    const restoreRes = await req(`/api/backups/${backup._id}/restore`, {
      method: 'POST',
      token: adminToken,
      body: { confirm: true },
    });
    assert.equal(restoreRes.status, 200);

    // 4. Verify database records and encrypted document stream are 100% restored!
    assert.equal((await Customer.find({})).length, beforeCustomers);
    assert.equal((await Booking.find({})).length, beforeBookings);
    assert.equal((await Transaction.find({})).length, beforeTxns);
    assert.equal((await Invoice.find({})).length, beforeInvoices);
    assert.equal((await CustomerDocument.find({ isDeleted: { $ne: true } })).length, beforeDocs);

    const restoredMeeraDoc = (await req('/api/documents?q=Meera', { token: adminToken })).data.documents[0];
    assert.ok(restoredMeeraDoc, 'Meera Nair document metadata should be restored');
    const signedAfter = await req(`/api/documents/${restoredMeeraDoc._id}/signed-url`, {
      method: 'POST',
      token: adminToken,
      body: { download: true },
    });
    const streamAfter = await req(signedAfter.data.url);
    assert.equal(streamAfter.status, 200);
    assert.equal(streamAfter.data.toString(), 'MEERA-NAIR-PAN-SCAN-SECRET-PAYLOAD');

    // Receptionist cannot access /api/backups (403)
    const recBackupList = await req('/api/backups', { token: receptionToken });
    assert.equal(recBackupList.status, 403);
  });

  it('7. Verifies role dashboard access, CORS headers, JSON 404 for unknown /api routes & production MongoDB guard', async () => {
    // All 4 staff roles can fetch /api/auth/me and /api/dashboard
    for (const [role, tok] of [
      ['ADMIN', adminToken],
      ['RECEPTIONIST', receptionToken],
      ['HOUSEKEEPING', housekeepingToken],
      ['ACCOUNTANT', accountantToken],
    ]) {
      const meRes = await req('/api/auth/me', { token: tok });
      assert.equal(meRes.status, 200, `${role} /api/auth/me should succeed`);
      assert.equal(meRes.data.role, role);

      const dashRes = await req('/api/dashboard', { token: tok });
      assert.equal(dashRes.status, 200, `${role} /api/dashboard should succeed`);
      assert.ok(dashRes.data.stats && Array.isArray(dashRes.data.rooms));
    }

    // Unknown /api/* returns JSON 404 (never SPA HTML)
    const unknownApi = await req('/api/does-not-exist', { token: adminToken });
    assert.equal(unknownApi.status, 404);
    assert.match(unknownApi.headers.get('content-type') || '', /application\/json/);

    // CORS allows Vercel origin when CORS_ORIGIN is not restricted
    const corsRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://royal-stay-hotel.vercel.app' },
    });
    assert.equal(corsRes.status, 200);
    assert.equal(corsRes.headers.get('access-control-allow-origin'), 'https://royal-stay-hotel.vercel.app');

    // Production DB mode refuses to silently fall back to local JSON without MONGODB_URI
    const prevEnv = process.env.NODE_ENV;
    const prevMode = process.env.DB_MODE;
    const prevUri = process.env.MONGODB_URI;
    try {
      process.env.NODE_ENV = 'production';
      process.env.DB_MODE = 'auto';
      process.env.MONGODB_URI = '';
      await assert.rejects(() => connectDatabase(), /MONGODB_URI is required in production/);
    } finally {
      process.env.NODE_ENV = prevEnv;
      process.env.DB_MODE = prevMode;
      process.env.MONGODB_URI = prevUri;
    }
  });
});
