const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const TEST_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'royal-stay-test-'));
process.env.NODE_ENV = 'test';
process.env.DB_MODE = 'local';
process.env.LOCAL_DATA_DIR = path.join(TEST_ROOT, 'db');
process.env.PRIVATE_VAULT_DIR = path.join(TEST_ROOT, 'private_vault');
process.env.PRIMARY_BACKUP_DIR = path.join(TEST_ROOT, 'private_backups');
process.env.BACKUP_SECONDARY_DIR = path.join(TEST_ROOT, 'private_backups_secondary');
process.env.LOGIN_RATE_LIMIT_MAX = '100';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const { DATA_DIR } = require('../src/db/localStore');
const { connectDatabase } = require('../src/db/connection');
const { seedIfEmpty } = require('../src/seed');
const { createApp } = require('../src/app');
const { JWT_SECRET } = require('../src/middleware/auth');
const { toISTDateISO, toISTTimeHHmm } = require('../src/utils/istTime');
const User = require('../src/models/User');
const ActivityLog = require('../src/models/ActivityLog');
const Customer = require('../src/models/Customer');
const CustomerDocument = require('../src/models/CustomerDocument');
const Booking = require('../src/models/Booking');
const Transaction = require('../src/models/Transaction');
const Invoice = require('../src/models/Invoice');

const PRIVATE_VAULT_DIR = process.env.PRIVATE_VAULT_DIR;
const PRIMARY_BACKUP_DIR = process.env.PRIMARY_BACKUP_DIR;
const SECONDARY_BACKUP_DIR = process.env.BACKUP_SECONDARY_DIR;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const makePng = (label) => Buffer.concat([PNG_MAGIC, Buffer.from(label)]);
const makeJpg = (label) => Buffer.concat([JPEG_MAGIC, Buffer.from(label)]);
const makeWebp = (label) => Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0x00, 0x00, 0x00]), Buffer.from('WEBP'), Buffer.from(label)]);
const makeHeic = (label) => Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypheic'), Buffer.from(label)]);
const makePdf = (label) => Buffer.from(`%PDF-1.4\n% ${label}\n%%EOF`);
const MEERA_PNG_BYTES = makePng('MEERA-NAIR-PAN-SCAN-SECRET-PAYLOAD');

let server;
let baseUrl;
let adminToken;
let receptionToken;
let accountantToken;
let housekeepingToken;
const testAgent = new http.Agent({ keepAlive: true, maxSockets: 2 });

async function req(urlPath, { method = 'GET', token = '', body = null, headers: extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;

  let payloadBuffer = null;
  if (body instanceof FormData) {
    const serialized = new Request('http://localhost/upload', { method: method === 'GET' ? 'POST' : method, body });
    headers['Content-Type'] = serialized.headers.get('content-type');
    payloadBuffer = Buffer.from(await serialized.arrayBuffer());
    headers['Content-Length'] = String(payloadBuffer.length);
  } else if (body !== null && body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payloadBuffer = Buffer.from(JSON.stringify(body), 'utf8');
    headers['Content-Length'] = String(payloadBuffer.length);
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const target = new URL(`${baseUrl}${urlPath}`);
      return await new Promise((resolve, reject) => {
        const request = http.request(
          {
            hostname: target.hostname,
            port: target.port,
            path: `${target.pathname}${target.search}`,
            method,
            headers,
            agent: testAgent,
          },
          (resp) => {
            const chunks = [];
            resp.on('data', (chunk) => chunks.push(chunk));
            resp.on('end', () => {
              const raw = Buffer.concat(chunks);
              const ct = String(resp.headers['content-type'] || '');
              const data = ct.includes('application/json')
                ? JSON.parse(raw.length ? raw.toString('utf8') : 'null')
                : raw;
              resolve({
                status: resp.statusCode,
                headers: {
                  get(name) {
                    const v = resp.headers[String(name || '').toLowerCase()];
                    if (v === undefined) return null;
                    return Array.isArray(v) ? v.join(', ') : String(v);
                  },
                },
                data,
              });
            });
          }
        );
        request.on('error', reject);
        if (payloadBuffer) request.write(payloadBuffer);
        request.end();
      });
    } catch (err) {
      if (attempt < 2 && ['EADDRINUSE', 'ECONNRESET'].includes(err?.code)) {
        await new Promise((r) => setTimeout(r, 30));
        continue;
      }
      throw err;
    }
  }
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
    testAgent.destroy();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (fs.existsSync(TEST_ROOT)) {
      fs.rmSync(TEST_ROOT, { recursive: true, force: true });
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

    // Spoofed/invalid file bytes pretending to be PNG -> 400
    const spoofedFd = new FormData();
    Object.entries(baseCust).forEach(([k, v]) => spoofedFd.append(k, v));
    spoofedFd.append('idProofType', 'PAN Card');
    spoofedFd.append('idProofNumber', 'ABCDE1234F');
    spoofedFd.append('idDocument', new Blob([Buffer.from('not-a-real-png')], { type: 'image/png' }), 'fake.png');
    assert.equal((await req('/api/customers', { method: 'POST', token: receptionToken, body: spoofedFd })).status, 400);

    // Non-Masked Aadhaar upload without legal authorization -> 400
    const nonMaskedBlockedFd = new FormData();
    Object.entries(baseCust).forEach(([k, v]) => nonMaskedBlockedFd.append(k, v));
    nonMaskedBlockedFd.append('idProofType', 'Non-Masked Aadhaar');
    nonMaskedBlockedFd.append('idProofNumber', '234567890123');
    nonMaskedBlockedFd.append('idDocument', new Blob([makePng('AADHAAR-NON-MASKED')], { type: 'image/png' }), 'aadhaar.png');
    assert.equal((await req('/api/customers', { method: 'POST', token: receptionToken, body: nonMaskedBlockedFd })).status, 400);

    // Masked Aadhaar upload (Aadhaar Card / Masked Aadhaar with valid PNG) -> 201!
    const maskedAadhaarFd = new FormData();
    Object.entries(baseCust).forEach(([k, v]) => maskedAadhaarFd.append(k, v));
    maskedAadhaarFd.append('idProofType', 'Masked Aadhaar');
    maskedAadhaarFd.append('idProofNumber', 'XXXX-XXXX-0123');
    maskedAadhaarFd.append('idDocument', new Blob([makePng('MASKED-AADHAAR-SCAN')], { type: 'image/png' }), 'masked-aadhaar.png');
    const maskedAadhaarOk = await req('/api/customers', { method: 'POST', token: receptionToken, body: maskedAadhaarFd });
    assert.equal(maskedAadhaarOk.status, 201);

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
    const plainBytes = MEERA_PNG_BYTES;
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

  it('4. Verifies ID Proof Records encrypted storage at rest, verification, data-requests, Document Vault removal & Admin delete', async () => {
    // Document Vault endpoints are removed/disabled (404)
    assert.equal((await req('/api/documents', { token: adminToken })).status, 404);

    // ID Proof Records lists Meera Nair with her encrypted document metadata cleanly
    const idRecRes = await req('/api/customers/id-proof-records?q=Meera', { token: adminToken });
    assert.equal(idRecRes.status, 200);
    assert.ok(idRecRes.data.records.length >= 1);
    const meeraRec = idRecRes.data.records[0];
    assert.ok(meeraRec.latestDocument && meeraRec.latestDocument._id);
    assert.ok(meeraRec.documentUploadDate);

    // Check raw file on disk in private_vault is encrypted (does NOT contain plaintext)
    const docMeta = await CustomerDocument.findById(meeraRec.latestDocument._id);
    const encFile = path.join(PRIVATE_VAULT_DIR, path.basename(docMeta.storageReference));
    assert.ok(fs.existsSync(encFile), 'Encrypted file must exist in private storage');
    const rawDiskText = fs.readFileSync(encFile).toString('utf8');
    assert.ok(!rawDiskText.includes('MEERA-NAIR-PAN-SCAN-SECRET-PAYLOAD'), 'Plaintext document bytes must never appear unencrypted on disk');

    // Verify document status (Pending -> Verified)
    const verifyRes = await req(`/api/customers/${meeraRec.customerId}/documents/${meeraRec.latestDocument._id}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { verificationStatus: 'Verified' },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.verificationStatus, 'Verified');

    // Accountant denied decrypted document stream (403); Admin streams exact decrypted bytes
    const deniedStream = await req(`/api/customers/${meeraRec.customerId}/documents/${meeraRec.latestDocument._id}/file`, {
      token: accountantToken,
    });
    assert.equal(deniedStream.status, 403);

    const streamRes = await req(`/api/customers/${meeraRec.customerId}/documents/${meeraRec.latestDocument._id}/file`, {
      token: adminToken,
    });
    assert.equal(streamRes.status, 200);
    assert.equal(streamRes.data.toString(), MEERA_PNG_BYTES.toString());

    // Unauthenticated access denied (401)
    assert.equal(
      (await req(`/api/customers/${meeraRec.customerId}/documents/${meeraRec.latestDocument._id}/file`)).status,
      401
    );

    // Log a customer Data Access Request
    const drRes = await req(`/api/customers/${meeraRec.customerId}/data-request`, {
      method: 'POST',
      token: adminToken,
      body: { requestType: 'Access', notes: 'Customer requested copy of stay and document metadata' },
    });
    assert.equal(drRes.status, 200);

    // Upload a temporary extra document and test Admin legal delete with audit reason
    const tmpFd = new FormData();
    tmpFd.append('documentType', 'Passport');
    tmpFd.append('documents', new Blob([makePdf('TEMP-PASSPORT-DELETE-TEST')], { type: 'application/pdf' }), 'temp.pdf');
    const upRes = await req(`/api/customers/${meeraRec.customerId}/documents`, { method: 'POST', token: receptionToken, body: tmpFd });
    assert.equal(upRes.status, 201);
    const tmpDocId = upRes.data.documents[0]._id;

    // Missing reason rejected (400)
    const delNoReason = await req(`/api/customers/${meeraRec.customerId}/documents/${tmpDocId}`, {
      method: 'DELETE',
      token: adminToken,
      body: {},
    });
    assert.equal(delNoReason.status, 400);

    const delOk = await req(`/api/customers/${meeraRec.customerId}/documents/${tmpDocId}`, {
      method: 'DELETE',
      token: adminToken,
      body: { reason: 'Customer withdrew consent for passport copy' },
    });
    assert.equal(delOk.status, 200);
    const delAudit = await ActivityLog.find({ action: 'DELETE_ID_DOCUMENT' });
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

    const restoredMeera = (await req('/api/customers/id-proof-records?q=Meera', { token: adminToken })).data.records[0];
    assert.ok(restoredMeera && restoredMeera.latestDocument, 'Meera Nair document metadata should be restored');
    const streamAfter = await req(`/api/customers/${restoredMeera.customerId}/documents/${restoredMeera.latestDocument._id}/file`, {
      token: adminToken,
    });
    assert.equal(streamAfter.status, 200);
    assert.equal(streamAfter.data.toString(), MEERA_PNG_BYTES.toString());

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
    const corsRes = await req('/api/health', {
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

  it('8. Verifies Monthly Expense Management, Salaries, Encrypted Receipts, Recurring Deduplication, P&L & Reports Export', async () => {
    const todayISO = toISTDateISO(new Date());
    const [curYear, curMonth] = todayISO.split('-').map(Number);

    // 1. Accountant adds an expense with an encrypted receipt
    const receiptBytes = Buffer.from('ELECTRICITY-RECEIPT-SECRET-BYTES');
    const expFd = new FormData();
    expFd.append('title', 'December Electricity Bill');
    expFd.append('category', 'Electricity Bill');
    expFd.append('amount', '4500');
    expFd.append('expenseDate', todayISO);
    expFd.append('paymentMethod', 'UPI');
    expFd.append('paymentStatus', 'Paid');
    expFd.append('paidByName', 'Hotel Accountant');
    expFd.append('vendorName', 'DGVCL Power');
    expFd.append('notes', 'Meter 101-112');
    expFd.append('receipt', new Blob([receiptBytes], { type: 'application/pdf' }), 'ebill.pdf');

    const createExp = await req('/api/expenses', { method: 'POST', token: accountantToken, body: expFd });
    assert.equal(createExp.status, 201);
    assert.match(createExp.data.expenseCode, /^EXP-\d{8}-\d{4}$/);
    const expId = createExp.data._id;

    // Verify encrypted receipt on disk is NOT plaintext and signed stream decrypts it
    const encPath = path.join(PRIVATE_VAULT_DIR, path.basename(createExp.data.receiptStorageReference));
    assert.ok(fs.existsSync(encPath));
    assert.ok(!fs.readFileSync(encPath, 'utf8').includes('ELECTRICITY-RECEIPT-SECRET-BYTES'));

    const signedReceipt = await req(`/api/expenses/${expId}/receipt/signed-url`, {
      method: 'POST',
      token: accountantToken,
      body: { download: false },
    });
    assert.equal(signedReceipt.status, 200);
    const streamReceipt = await req(signedReceipt.data.url);
    assert.equal(streamReceipt.status, 200);
    assert.equal(streamReceipt.data.toString(), 'ELECTRICITY-RECEIPT-SECRET-BYTES');

    // 2. Accountant records Employee Salary (Unpaid initially, then edits/marks Paid)
    const salaryRes = await req('/api/expenses', {
      method: 'POST',
      token: accountantToken,
      body: {
        title: 'Reception Staff Salary',
        category: 'Employee Salary',
        amount: 12000,
        expenseDate: todayISO,
        paymentMethod: 'Bank Transfer',
        paymentStatus: 'Unpaid',
        vendorName: 'Ramesh Kumar',
      },
    });
    assert.equal(salaryRes.status, 201);
    const salaryId = salaryRes.data._id;

    const editSalary = await req(`/api/expenses/${salaryId}`, {
      method: 'PUT',
      token: accountantToken,
      body: { amount: 12500, notes: 'Includes overtime' },
    });
    assert.equal(editSalary.status, 200);
    assert.equal(editSalary.data.amount, 12500);

    // 3. Dashboard & Monthly report calculations (Paid vs Unpaid, Salaries, Categories)
    const dashRes = await req(`/api/expenses/dashboard?year=${curYear}&month=${curMonth}`, { token: accountantToken });
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.data.kpis.todaysExpenses, 17000);
    assert.equal(dashRes.data.kpis.thisMonthExpenses, 17000);
    assert.equal(dashRes.data.kpis.pendingPayments, 12500);
    assert.equal(dashRes.data.kpis.totalEmployeeSalaries, 12500);

    const monRes = await req(`/api/expenses/monthly?year=${curYear}&month=${curMonth}`, { token: adminToken });
    assert.equal(monRes.status, 200);
    assert.equal(monRes.data.summary.totalMonthlyExpenses, 17000);
    assert.equal(monRes.data.summary.paidTotal, 4500);
    assert.equal(monRes.data.summary.unpaidTotal, 12500);
    assert.equal(monRes.data.paidExpenses.length, 1);
    assert.equal(monRes.data.unpaidExpenses.length, 1);

    // Mark salary Paid
    const markPaid = await req(`/api/expenses/${salaryId}/status`, {
      method: 'PATCH',
      token: accountantToken,
      body: { paymentStatus: 'Paid' },
    });
    assert.equal(markPaid.status, 200);
    assert.equal(markPaid.data.paymentStatus, 'Paid');

    // 4. Recurring monthly expense: created as Unpaid, prevents duplicate in same month
    const recRule = await req('/api/expenses/recurring', {
      method: 'POST',
      token: accountantToken,
      body: {
        title: 'Fiber Internet Bill',
        category: 'Internet / Wi-Fi',
        amount: 1500,
        dueDayOfMonth: 5,
        paymentMethod: 'UPI',
        vendorName: 'JioFiber',
      },
    });
    assert.equal(recRule.status, 201);
    const ruleId = recRule.data._id;

    const gen1 = await req(`/api/expenses/recurring/${ruleId}/generate`, {
      method: 'POST',
      token: accountantToken,
      body: { year: curYear, month: curMonth },
    });
    assert.equal(gen1.status, 201);
    assert.equal(gen1.data.paymentStatus, 'Unpaid');

    const genDup = await req(`/api/expenses/recurring/${ruleId}/generate`, {
      method: 'POST',
      token: accountantToken,
      body: { year: curYear, month: curMonth },
    });
    assert.equal(genDup.status, 409);

    // 5. Export Monthly PDF & Excel
    const expPdf = await req(`/api/expenses/monthly/pdf?year=${curYear}&month=${curMonth}`, { token: accountantToken });
    assert.equal(expPdf.status, 200);
    assert.equal(expPdf.data.subarray(0, 5).toString(), '%PDF-');

    const expXls = await req(`/api/expenses/monthly/excel?year=${curYear}&month=${curMonth}`, { token: accountantToken });
    assert.equal(expXls.status, 200);
    assert.equal(expXls.data.subarray(0, 2).toString(), 'PK');

    // 6. Profit & Loss: deduplicates transactions, separates pending receivables, calculates Net = Revenue - Expenses
    const pnlRes = await req(`/api/expenses/profit-loss?year=${curYear}&month=${curMonth}`, { token: accountantToken });
    assert.equal(pnlRes.status, 200);
    assert.equal(pnlRes.data.expenses.totalMonthlyExpenses, 18500);
    assert.equal(
      pnlRes.data.netOperatingBalance,
      pnlRes.data.revenue.actualRevenueReceived - pnlRes.data.expenses.totalMonthlyExpenses
    );

    // 7. Role permissions: Receptionist & Housekeeping blocked; Accountant cannot delete; Admin can manage categories & delete
    assert.equal((await req('/api/expenses', { token: receptionToken })).status, 403);
    assert.equal((await req('/api/expenses', { token: housekeepingToken })).status, 403);
    assert.equal((await req(`/api/expenses/${expId}`, { method: 'DELETE', token: accountantToken })).status, 403);

    const catUp = await req('/api/expenses/categories', {
      method: 'PUT',
      token: adminToken,
      body: { categories: ['Electricity Bill', 'Water Bill', 'Employee Salary', 'Internet / Wi-Fi', 'Other Expenses'] },
    });
    assert.equal(catUp.status, 200);
    assert.equal((await req('/api/expenses/categories', { method: 'PUT', token: accountantToken, body: { categories: ['Test'] } })).status, 403);

    const delOk = await req(`/api/expenses/${gen1.data._id}`, { method: 'DELETE', token: adminToken });
    assert.equal(delOk.status, 200);
  });

  it('9. Verifies 12 identical Standard Rooms, AC/Non-AC pricing, booking & checkout across all 12 rooms, overlap prevention & restart persistence', async () => {
    // 1. Verify all 12 rooms (101-112) on Floor 1 are Standard Room
    const roomsBefore = await req('/api/rooms', { token: adminToken });
    assert.equal(roomsBefore.status, 200);
    assert.equal(roomsBefore.data.length, 12);
    for (const r of roomsBefore.data) {
      assert.equal(r.roomType, 'Standard Room');
      assert.equal(r.floor, 1);
      assert.ok(['AC', 'Non-AC'].includes(r.acType));
    }

    // Cannot create 13th room
    const add13 = await req('/api/rooms', {
      method: 'POST',
      token: adminToken,
      body: { roomNumber: '113', acType: 'AC', pricePerNight: 2200 },
    });
    assert.equal(add13.status, 400);

    // 2. Admin configures AC & Non-AC prices and toggles room 101 to AC & back to Non-AC
    const priceRes = await req('/api/rooms/pricing', {
      method: 'PATCH',
      token: adminToken,
      body: { acRoomPrice: 2400, nonAcRoomPrice: 1600 },
    });
    assert.equal(priceRes.status, 200);

    // Receptionist & Accountant cannot change room pricing or room config
    assert.equal((await req('/api/rooms/pricing', { method: 'PATCH', token: receptionToken, body: { acRoomPrice: 100 } })).status, 403);
    assert.equal((await req('/api/rooms/pricing', { method: 'PATCH', token: accountantToken, body: { acRoomPrice: 100 } })).status, 403);

    const roomsAfterPrice = await req('/api/rooms', { token: receptionToken });
    const r101 = roomsAfterPrice.data.find((r) => r.roomNumber === '101');
    const r103 = roomsAfterPrice.data.find((r) => r.roomNumber === '103');
    assert.equal(r101.acType, 'Non-AC');
    assert.equal(r101.pricePerNight, 1600);
    assert.equal(r103.acType, 'AC');
    assert.equal(r103.pricePerNight, 2400);

    // Toggle 101 -> AC (adopts AC price 2400), then back to Non-AC (adopts 1600)
    const toggleAc = await req(`/api/rooms/${r101._id}`, { method: 'PUT', token: adminToken, body: { acType: 'AC' } });
    assert.equal(toggleAc.status, 200);
    assert.equal(toggleAc.data.pricePerNight, 2400);
    const toggleBack = await req(`/api/rooms/${r101._id}`, { method: 'PUT', token: adminToken, body: { acType: 'Non-AC' } });
    assert.equal(toggleBack.status, 200);
    assert.equal(toggleBack.data.pricePerNight, 1600);

    // 3. Create one guest & test booking + overlap prevention + check-out across all 12 rooms (101-112)
    const guestRes = await req('/api/customers', {
      method: 'POST',
      token: receptionToken,
      body: {
        fullName: 'Vikram Desai',
        mobile: '9822334455',
        address: '12 Station Road',
        city: 'Surat',
        state: 'Gujarat',
        pinCode: '395003',
        nationality: 'Indian',
        idProofType: 'PAN Card',
        idProofNumber: 'VIKRM1234D',
      },
    });
    assert.equal(guestRes.status, 201);
    const custId = guestRes.data._id;

    const todayISO = toISTDateISO(new Date());
    const nowTimeStr = toISTTimeHHmm(new Date());
    const tomorrowISO = toISTDateISO(new Date(Date.now() + 86400000));
    const day3ISO = toISTDateISO(new Date(Date.now() + 2 * 86400000));

    // Book & check-out all 12 rooms sequentially; verify overlap conflict on room 101 while occupied
    for (let idx = 0; idx < roomsAfterPrice.data.length; idx++) {
      const rm = roomsAfterPrice.data[idx];
      const expectedRate = rm.acType === 'Non-AC' ? 1600 : 2400;

      // Receptionist tries passing an unauthorized rate override -> backend enforces room's configured AC/Non-AC rate
      const bk = await req('/api/bookings', {
        method: 'POST',
        token: receptionToken,
        body: {
          bookingType: 'Walk-In',
          customerId: custId,
          roomId: rm._id,
          checkInDate: todayISO,
          expectedCheckOutDate: day3ISO,
          checkInTimeStr: nowTimeStr,
          expectedCheckOutTimeStr: '11:00',
          roomRatePerNight: 100,
          discount: 200,
          advanceAmount: 500,
          paymentMethod: 'Cash',
        },
      });
      assert.equal(bk.status, 201, `Walk-in for Room ${rm.roomNumber} failed`);
      assert.equal(bk.data.roomType, 'Standard Room');
      assert.equal(bk.data.acType, rm.acType);
      assert.equal(bk.data.roomRatePerNight, expectedRate);
      assert.equal(bk.data.nights, 2);
      assert.equal(bk.data.totalAmount, 2 * expectedRate - 200);

      // Overlapping booking on the same occupied room MUST fail with 409
      const overlapRes = await req('/api/bookings', {
        method: 'POST',
        token: receptionToken,
        body: {
          bookingType: 'Reservation',
          customerId: custId,
          roomId: rm._id,
          checkInDate: tomorrowISO,
          expectedCheckOutDate: day3ISO,
          checkInTimeStr: '12:00',
          expectedCheckOutTimeStr: '11:00',
        },
      });
      assert.equal(overlapRes.status, 409, `Overlap check for Room ${rm.roomNumber} should return 409`);

      // Verify Room Management endpoint displays guest name + check-in/check-out dates while occupied
      const liveRooms = await req('/api/rooms', { token: receptionToken });
      const liveMatch = liveRooms.data.find((x) => x._id === rm._id);
      assert.equal(liveMatch.activeGuestName, 'Vikram Desai');
      assert.ok(liveMatch.activeCheckInDate && liveMatch.activeCheckOutDate);

      // Check-out & mark Clean
      const co = await req(`/api/bookings/${bk.data._id}/check-out`, {
        method: 'POST',
        token: receptionToken,
        body: { collectAmount: bk.data.remainingAmount, paymentMethod: 'Cash' },
      });
      assert.equal(co.status, 200);

      const hk = await req(`/api/rooms/${rm._id}/housekeeping`, {
        method: 'PATCH',
        token: housekeepingToken,
        body: { housekeepingStatus: 'Clean' },
      });
      assert.equal(hk.status, 200);
    }

    // 4. Simulate server restart & re-seed: verify all expenses, rooms, bookings, and customers persist without overwriting
    const expensesBeforeRestart = await req('/api/expenses', { token: adminToken });
    const countExpBefore = expensesBeforeRestart.data.length;
    await seedIfEmpty();
    const expensesAfterRestart = await req('/api/expenses', { token: adminToken });
    assert.equal(expensesAfterRestart.data.length, countExpBefore);
    const roomsAfterRestart = await req('/api/rooms', { token: adminToken });
    assert.equal(roomsAfterRestart.data.find((r) => r.roomNumber === '101').pricePerNight, 1600);
    assert.equal(roomsAfterRestart.data.find((r) => r.roomNumber === '103').pricePerNight, 2400);
  });

  it('10. Verifies Universal ID Document Upload System (Masked/Non-Masked Aadhaar, all ID types, PDF/JPG/JPEG/PNG/WEBP/HEIC, camera upload, dedup, oversized & replacement)', async () => {
    const custList = await req('/api/customers?q=Vikram', { token: adminToken });
    const custId = custList.data[0]._id;

    // 1. Upload Masked Aadhaar (PNG), Aadhaar Card (JPG), PAN Card (JPG), Passport (JPEG), Driving Licence (PDF), Voter ID (WEBP), Other Govt ID (PDF) & Mobile Camera (HEIC + empty MIME JPEG)
    const uploadCases = [
      { docType: 'Masked Aadhaar', mask: 'Masked', file: makePng('MASKED-AADHAAR-1'), mime: 'image/png', name: 'aadhaar-masked.png', expectedFmt: 'PNG' },
      { docType: 'Aadhaar Card', mask: 'Masked', file: makeJpg('AADHAAR-CARD-MASKED'), mime: 'image/jpeg', name: 'aadhaar-card.jpg', expectedFmt: 'JPG' },
      { docType: 'PAN Card', mask: 'Not Applicable', file: makeJpg('PAN-CARD-JPG'), mime: 'image/jpeg', name: 'pan-card.jpg', expectedFmt: 'JPG' },
      { docType: 'Passport', mask: 'Not Applicable', file: makeJpg('PASSPORT-JPEG'), mime: 'image/jpeg', name: 'passport.jpeg', expectedFmt: 'JPEG' },
      { docType: 'Driving Licence', mask: 'Not Applicable', file: makePdf('DL-PDF'), mime: 'application/pdf', name: 'dl.pdf', expectedFmt: 'PDF' },
      { docType: 'Voter ID', mask: 'Not Applicable', file: makeWebp('VOTER-ID-WEBP'), mime: 'image/webp', name: 'voter.webp', expectedFmt: 'WEBP' },
      { docType: 'Other Government ID', mask: 'Not Applicable', file: makePdf('OTHER-GOV-ID-PDF'), mime: 'application/pdf', name: 'govid.pdf', expectedFmt: 'PDF' },
      { docType: 'Passport', mask: 'Not Applicable', file: makeHeic('IPHONE-CAMERA-HEIC'), mime: 'image/heic', name: 'cam-passport.heic', expectedFmt: 'HEIC' },
      { docType: 'PAN Card', mask: 'Not Applicable', file: makeJpg('MOBILE-CAMERA-GENERIC-MIME'), mime: 'application/octet-stream', name: 'camera_capture.jpg', expectedFmt: 'JPG' },
    ];

    let firstUploadedDocId = '';
    for (const c of uploadCases) {
      const fd = new FormData();
      fd.append('documentType', c.docType);
      fd.append('aadhaarMaskStatus', c.mask);
      fd.append('documents', new Blob([c.file], { type: c.mime }), c.name);
      const res = await req(`/api/customers/${custId}/documents`, { method: 'POST', token: receptionToken, body: fd });
      assert.equal(res.status, 201, `Upload ${c.docType} (${c.name}) should succeed`);
      const doc = res.data.documents[0];
      assert.equal(doc.fileFormat, c.expectedFmt);
      assert.equal(doc.aadhaarMaskStatus, c.mask);
      assert.equal(doc.encrypted, true);
      if (!firstUploadedDocId) firstUploadedDocId = doc._id;

      // Verify DB metadata encrypted on disk and decrypted streaming returns exact bytes
      const dbDoc = await CustomerDocument.findById(doc._id);
      const encPath = path.join(PRIVATE_VAULT_DIR, path.basename(dbDoc.storageReference));
      assert.ok(fs.existsSync(encPath));

      const streamed = await req(`/api/customers/${custId}/documents/${doc._id}/file`, { token: adminToken });
      assert.equal(streamed.status, 200);
      assert.equal(streamed.data.toString(), c.file.toString());
    }

    // Duplicate upload prevention -> 409 when uploading exact same bytes again
    const dupFd = new FormData();
    dupFd.append('documentType', 'Masked Aadhaar');
    dupFd.append('documents', new Blob([uploadCases[0].file], { type: 'image/png' }), 'dup.png');
    assert.equal((await req(`/api/customers/${custId}/documents`, { method: 'POST', token: receptionToken, body: dupFd })).status, 409);

    // Non-Masked Aadhaar rejected when aadhaarLegalAuthorization is false -> 400
    const nonMaskedDeny = new FormData();
    nonMaskedDeny.append('documentType', 'Non-Masked Aadhaar');
    nonMaskedDeny.append('documents', new Blob([makePdf('NON-MASKED-AADHAAR')], { type: 'application/pdf' }), 'full-aadhaar.pdf');
    assert.equal((await req(`/api/customers/${custId}/documents`, { method: 'POST', token: adminToken, body: nonMaskedDeny })).status, 400);

    // Enable aadhaarLegalAuthorization -> Non-Masked Aadhaar upload succeeds (201) -> restore setting to false
    await req('/api/settings', {
      method: 'PUT',
      token: adminToken,
      body: { aadhaarLegalAuthorization: true, aadhaarAuthorizationNote: 'Statutory KYC test authorization' },
    });
    const nonMaskedAllow = new FormData();
    nonMaskedAllow.append('documentType', 'Non-Masked Aadhaar');
    nonMaskedAllow.append('documents', new Blob([makePdf('NON-MASKED-AADHAAR-AUTHORIZED')], { type: 'application/pdf' }), 'full-aadhaar-auth.pdf');
    const nonMaskedOk = await req(`/api/customers/${custId}/documents`, { method: 'POST', token: adminToken, body: nonMaskedAllow });
    assert.equal(nonMaskedOk.status, 201);
    assert.equal(nonMaskedOk.data.documents[0].aadhaarMaskStatus, 'Non-Masked');

    await req('/api/settings', {
      method: 'PUT',
      token: adminToken,
      body: { aadhaarLegalAuthorization: false, aadhaarAuthorizationNote: '' },
    });

    // Invalid & executable file rejection + oversized file rejection (> 10 MB)
    const txtFd = new FormData();
    txtFd.append('documentType', 'PAN Card');
    txtFd.append('documents', new Blob([Buffer.from('plain text')], { type: 'text/plain' }), 'notes.txt');
    assert.equal((await req(`/api/customers/${custId}/documents`, { method: 'POST', token: receptionToken, body: txtFd })).status, 400);

    const exeFd = new FormData();
    exeFd.append('documentType', 'Passport');
    exeFd.append('documents', new Blob([Buffer.from('MZ\x90\x00EXECUTABLE')], { type: 'application/octet-stream' }), 'payload.exe');
    assert.equal((await req(`/api/customers/${custId}/documents`, { method: 'POST', token: receptionToken, body: exeFd })).status, 400);

    const fakePdfFd = new FormData();
    fakePdfFd.append('documentType', 'Passport');
    fakePdfFd.append('documents', new Blob([Buffer.from('NOT-A-PDF-HEADER')], { type: 'application/pdf' }), 'bad.pdf');
    assert.equal((await req(`/api/customers/${custId}/documents`, { method: 'POST', token: receptionToken, body: fakePdfFd })).status, 400);

    const mimeMismatchFd = new FormData();
    mimeMismatchFd.append('documentType', 'Passport');
    mimeMismatchFd.append('documents', new Blob([makePdf('PDF-IN-PNG')], { type: 'image/png' }), 'sneaky.png');
    assert.equal((await req(`/api/customers/${custId}/documents`, { method: 'POST', token: receptionToken, body: mimeMismatchFd })).status, 400);

    const oversizedBuf = Buffer.concat([PNG_MAGIC, Buffer.alloc(10 * 1024 * 1024 + 1024, 0x41)]);
    const oversizedFd = new FormData();
    oversizedFd.append('documentType', 'PAN Card');
    oversizedFd.append('documents', new Blob([oversizedBuf], { type: 'image/png' }), 'huge.png');
    assert.equal((await req(`/api/customers/${custId}/documents`, { method: 'POST', token: receptionToken, body: oversizedFd })).status, 400);

    // Replace an uploaded document -> updates metadata, removes old encrypted blob, streams new decrypted bytes
    const oldMeta = await CustomerDocument.findById(firstUploadedDocId);
    const oldEncPath = path.join(PRIVATE_VAULT_DIR, path.basename(oldMeta.storageReference));
    assert.ok(fs.existsSync(oldEncPath));

    const replacementPdf = makePdf('REPLACED-AADHAAR-MASKED-PDF');
    const repFd = new FormData();
    repFd.append('documentType', 'Masked Aadhaar');
    repFd.append('aadhaarMaskStatus', 'Masked');
    repFd.append('document', new Blob([replacementPdf], { type: 'application/pdf' }), 'replaced-aadhaar.pdf');
    const repRes = await req(`/api/customers/${custId}/documents/${firstUploadedDocId}`, {
      method: 'PUT',
      token: receptionToken,
      body: repFd,
    });
    assert.equal(repRes.status, 200);
    assert.equal(repRes.data.originalName, 'replaced-aadhaar.pdf');
    assert.equal(repRes.data.fileFormat, 'PDF');
    assert.equal(fs.existsSync(oldEncPath), false, 'Previous encrypted blob should be removed after replacement');

    const streamedReplaced = await req(`/api/customers/${custId}/documents/${firstUploadedDocId}/file`, {
      token: adminToken,
    });
    assert.equal(streamedReplaced.status, 200);
    assert.equal(streamedReplaced.data.toString(), replacementPdf.toString());

    // Unauthorized access blocked (Accountant & Housekeeping always 403; Receptionist 403 if Admin restricts roles to ['ADMIN'])
    assert.equal((await req('/api/customers/id-proof-records', { token: accountantToken })).status, 403);
    assert.equal((await req('/api/customers/id-proof-records', { token: housekeepingToken })).status, 403);

    await req('/api/settings', { method: 'PUT', token: adminToken, body: { idProofAuthorizedRoles: ['ADMIN'] } });
    assert.equal(
      (await req(`/api/customers/${custId}/documents/${firstUploadedDocId}/file`, { token: receptionToken })).status,
      403
    );
    await req('/api/settings', { method: 'PUT', token: adminToken, body: { idProofAuthorizedRoles: ['ADMIN', 'RECEPTIONIST'] } });
  });

  it('11. Enforces API security, RBAC, brute-force lockout, signup checks, token revocation, CORS & sanitization', async () => {
    // 1. Unauthenticated access blocked with 401 across protected resources
    for (const protectedPath of [
      '/api/bookings',
      '/api/customers',
      '/api/expenses/dashboard',
      '/api/expenses/profit-loss',
      '/api/transactions',
      '/api/settings/backups',
      '/api/auth/users',
    ]) {
      const unauth = await req(protectedPath);
      assert.equal(unauth.status, 401, `Expected 401 on unauthenticated GET ${protectedPath}`);
    }

    // 2. Role-Based Access Control (RBAC) & Customer Data Privacy
    assert.equal((await req('/api/expenses/dashboard', { token: housekeepingToken })).status, 403);
    assert.equal((await req('/api/expenses/profit-loss', { token: housekeepingToken })).status, 403);
    assert.equal((await req('/api/transactions', { token: housekeepingToken })).status, 403);
    assert.equal((await req('/api/bookings', { token: housekeepingToken })).status, 403);
    assert.equal((await req('/api/customers', { token: housekeepingToken })).status, 403);
    assert.equal((await req('/api/search?q=a', { token: housekeepingToken })).status, 403);
    assert.equal((await req('/api/settings/backups', { token: housekeepingToken })).status, 403);
    assert.equal((await req('/api/settings', { method: 'PUT', token: housekeepingToken, body: { hotelName: 'Hacked' } })).status, 403);
    const hkSettings = await req('/api/settings', { token: housekeepingToken });
    assert.equal(hkSettings.status, 200);
    assert.equal(hkSettings.data.gstNumber, undefined);
    assert.equal(hkSettings.data.idProofRetentionDays, undefined);

    const hkRooms = await req('/api/rooms', { token: housekeepingToken });
    assert.equal(hkRooms.status, 200);
    for (const r of hkRooms.data) {
      assert.equal(r.activeGuestName, null, 'Housekeeping should not see activeGuestName');
      assert.equal(r.activeBookingCode, null, 'Housekeeping should not see activeBookingCode');
    }

    assert.equal((await req('/api/expenses/dashboard', { token: receptionToken })).status, 403);
    assert.equal((await req('/api/expenses/profit-loss', { token: receptionToken })).status, 403);
    assert.equal((await req('/api/settings', { method: 'PUT', token: receptionToken, body: { hotelName: 'Hacked' } })).status, 403);
    assert.equal((await req('/api/settings/backups', { token: receptionToken })).status, 403);
    assert.equal((await req('/api/auth/users', { token: receptionToken })).status, 403);

    assert.equal((await req('/api/customers', { token: accountantToken })).status, 403);
    assert.equal((await req('/api/customers/id-proof-records', { token: accountantToken })).status, 403);
    assert.equal((await req('/api/settings', { method: 'PUT', token: accountantToken, body: { hotelName: 'Hacked' } })).status, 403);
    assert.equal((await req('/api/settings/backups', { token: accountantToken })).status, 403);
    const accSearch = await req('/api/search?q=meera', { token: accountantToken });
    assert.equal(accSearch.status, 200);
    assert.equal(accSearch.data.customers.length, 0, 'Accountant global search should omit customer PII records');

    // 3. Invalid login generic error & brute-force lockout (5 fails -> 429)
    const unknownUserLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'doesnotexist_xyz', password: 'WrongPassword!1' },
    });
    assert.equal(unknownUserLogin.status, 401);
    assert.equal(unknownUserLogin.data.message, 'Invalid username or password.');

    // Create dedicated user for lockout, password policy, and token revocation tests
    const secStaff = await req('/api/auth/users', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Security Test Desk',
        username: 'sec_desk_test',
        password: 'InitialStrong#Password1',
        role: 'RECEPTIONIST',
        phone: '9000001234',
        email: 'secdesk@royalstay.test',
      },
    });
    assert.equal(secStaff.status, 201);
    const createdStaffRecord = await User.findOne({ username: 'sec_desk_test' });
    assert.ok(createdStaffRecord.passwordHash.startsWith('$2'), 'Password must be bcrypt hashed');
    assert.notEqual(createdStaffRecord.passwordHash, 'InitialStrong#Password1');

    // 4 wrong attempts -> 401; 5th attempt triggers lockout -> 429; 6th attempt -> 429
    for (let i = 1; i <= 4; i++) {
      const badTry = await req('/api/auth/login', {
        method: 'POST',
        body: { username: 'sec_desk_test', password: `WrongPass!${i}` },
      });
      assert.equal(badTry.status, 401);
      assert.equal(badTry.data.message, 'Invalid username or password.');
    }
    const fifthTry = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'sec_desk_test', password: 'WrongPass!5' },
    });
    assert.equal(fifthTry.status, 429);
    const lockedEvenCorrect = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'sec_desk_test', password: 'InitialStrong#Password1' },
    });
    assert.equal(lockedEvenCorrect.status, 429);

    // Clear lock via DB for next tests & log in cleanly with HttpOnly cookie + JWT
    createdStaffRecord.failedLoginAttempts = 0;
    createdStaffRecord.lockUntil = null;
    await createdStaffRecord.save();

    const goodLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'sec_desk_test', password: 'InitialStrong#Password1', rememberMe: false },
    });
    assert.equal(goodLogin.status, 200);
    const staffToken = goodLogin.data.token;
    assert.ok(staffToken);
    const setCookieHeader = goodLogin.headers.get('set-cookie') || '';
    assert.ok(setCookieHeader.includes('rsh_session='), 'Login should issue rsh_session HttpOnly cookie');
    assert.ok(setCookieHeader.includes('HttpOnly'));

    // Cookie auth should work even without Authorization header
    const cookieVal = setCookieHeader.split(';')[0];
    const cookieMe = await req('/api/auth/me', { headers: { Cookie: cookieVal } });
    assert.equal(cookieMe.status, 200);
    assert.equal(cookieMe.data.username, 'sec_desk_test');

    // 4. Expired JWT rejected (401)
    const expiredJwt = jwt.sign(
      { id: String(createdStaffRecord._id), role: 'RECEPTIONIST', username: 'sec_desk_test', tv: 0, jti: 'expired-jti' },
      JWT_SECRET,
      { expiresIn: -10 }
    );
    assert.equal((await req('/api/auth/me', { token: expiredJwt })).status, 401);

    // 5. Logout revokes JWT (401 on replay)
    const logoutRes = await req('/api/auth/logout', { method: 'POST', token: staffToken });
    assert.equal(logoutRes.status, 200);
    assert.ok((logoutRes.headers.get('set-cookie') || '').includes('Max-Age=0'));
    assert.equal((await req('/api/auth/me', { token: staffToken })).status, 401, 'Revoked token must be rejected');

    // 6. Change password enforces complexity & invalidates older JWTs via tokenVersion
    const relogin = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'sec_desk_test', password: 'InitialStrong#Password1' },
    });
    assert.equal(relogin.status, 200);
    const oldToken = relogin.data.token;

    const weakChange = await req('/api/auth/change-password', {
      method: 'POST',
      token: oldToken,
      body: { currentPassword: 'InitialStrong#Password1', newPassword: 'weak' },
    });
    assert.equal(weakChange.status, 400);

    const strongChange = await req('/api/auth/change-password', {
      method: 'POST',
      token: oldToken,
      body: { currentPassword: 'InitialStrong#Password1', newPassword: 'RotatedStrong#Password2' },
    });
    assert.equal(strongChange.status, 200);
    assert.equal((await req('/api/auth/me', { token: oldToken })).status, 401, 'Old JWT invalidated after password change');

    // 7. Public Customer Signup works & Public Staff Registration is blocked (403)
    const staffSignupBlocked = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        fullName: 'Public Staff Try',
        username: 'pub_staff_try',
        email: 'pubstaff@royalstay.test',
        mobile: '9876543298',
        password: 'StrongPassword!99',
        confirmPassword: 'StrongPassword!99',
        role: 'RECEPTIONIST',
      },
    });
    assert.equal(staffSignupBlocked.status, 403);

    const escalationTry = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        fullName: 'Malicious Escalator',
        username: 'mal_admin',
        email: 'mal@royalstay.test',
        mobile: '9876543299',
        password: 'StrongPassword!99',
        confirmPassword: 'StrongPassword!99',
        role: 'ADMIN',
      },
    });
    assert.equal(escalationTry.status, 403);

    const botTrapTry = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        fullName: 'Bot User',
        username: 'bot_user',
        email: 'bot@royalstay.test',
        mobile: '9876543288',
        password: 'StrongPassword!99',
        confirmPassword: 'StrongPassword!99',
        website: 'https://spam.example',
      },
    });
    assert.equal(botTrapTry.status, 400);

    const mismatchTry = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        fullName: 'Mismatch User',
        username: 'mismatch_u',
        email: 'mismatch@royalstay.test',
        mobile: '9876543277',
        password: 'StrongPassword!99',
        confirmPassword: 'DifferentPassword!99',
      },
    });
    assert.equal(mismatchTry.status, 400);

    const validSignup = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        fullName: 'Public Guest User',
        username: 'guest_signup_user',
        email: 'guest@royalstay.test',
        mobile: '9876501122',
        password: 'GuestStrong#Password1',
        confirmPassword: 'GuestStrong#Password1',
      },
    });
    assert.equal(validSignup.status, 201);
    assert.equal(validSignup.data.user.role, 'CUSTOMER');
    assert.equal(validSignup.data.user.isActive, true);

    // Public customer can sign in, but gets 403 on all staff/hotel endpoints
    const custLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'guest_signup_user', password: 'GuestStrong#Password1' },
    });
    assert.equal(custLogin.status, 200);
    const custToken = custLogin.data.token;
    assert.equal((await req('/api/dashboard', { token: custToken })).status, 403);
    assert.equal((await req('/api/rooms', { token: custToken })).status, 403);
    assert.equal((await req('/api/customers', { token: custToken })).status, 403);
    assert.equal((await req('/api/auth/users', { token: custToken })).status, 403);

    // Duplicate email / mobile rejected -> 409
    const dupEmail = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        fullName: 'Duplicate Email',
        username: 'unique_uname_1',
        email: 'guest@royalstay.test',
        mobile: '9876509988',
        password: 'GuestStrong#Password1',
        confirmPassword: 'GuestStrong#Password1',
      },
    });
    assert.equal(dupEmail.status, 409);

    const dupMobile = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        fullName: 'Duplicate Mobile',
        username: 'unique_uname_2',
        email: 'unique2@royalstay.test',
        mobile: '9876501122',
        password: 'GuestStrong#Password1',
        confirmPassword: 'GuestStrong#Password1',
      },
    });
    assert.equal(dupMobile.status, 409);

    // Admin can update staff role & deactivate; ADMIN cannot escalate self/others to SUPER_ADMIN
    const rolePromotionBlocked = await req(`/api/auth/users/${createdStaffRecord._id}`, {
      method: 'PUT',
      token: adminToken,
      body: { role: 'SUPER_ADMIN' },
    });
    assert.equal(rolePromotionBlocked.status, 403);

    const roleUpdateOk = await req(`/api/auth/users/${createdStaffRecord._id}`, {
      method: 'PUT',
      token: adminToken,
      body: { role: 'ACCOUNTANT' },
    });
    assert.equal(roleUpdateOk.status, 200);
    assert.equal(roleUpdateOk.data.role, 'ACCOUNTANT');

    // Forgot password returns generic response for both existing & unknown users
    const forgotKnown = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: { identifier: 'guest@royalstay.test' },
    });
    const forgotUnknown = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: { identifier: 'nonexistent@royalstay.test' },
    });
    assert.equal(forgotKnown.status, 200);
    assert.equal(forgotUnknown.status, 200);
    assert.equal(forgotKnown.data.message, forgotUnknown.data.message);

    // 8. CORS, Security Headers, NoSQL Injection, XSS Sanitization & Invalid ObjectId
    const evilCors = await req('/api/health', { headers: { Origin: 'https://evil.example' } });
    assert.equal(evilCors.status, 403);

    const allowedCors = await req('/api/health', { headers: { Origin: 'https://royal-stay-hotel-self.vercel.app' } });
    assert.equal(allowedCors.status, 200);
    assert.equal(allowedCors.headers.get('access-control-allow-origin'), 'https://royal-stay-hotel-self.vercel.app');
    assert.equal(allowedCors.headers.get('x-frame-options'), 'DENY');
    assert.equal(allowedCors.headers.get('x-powered-by'), null);

    const nosqlTry = await req('/api/auth/login', {
      method: 'POST',
      body: { username: { $ne: '' }, password: 'anything' },
    });
    assert.equal(nosqlTry.status, 400);

    const badObjId = await req('/api/bookings/not-an-id', { token: adminToken });
    assert.equal(badObjId.status, 400);

    const xssExpense = await req('/api/expenses', {
      method: 'POST',
      token: adminToken,
      body: {
        title: '<script>alert(1)</script>Lobby Bulb',
        category: 'Other Expenses',
        amount: 250,
        expenseDate: toISTDateISO(),
        paymentMethod: 'Cash',
        paymentStatus: 'Paid',
        vendorName: 'Royal Hardware',
      },
    });
    assert.equal(xssExpense.status, 201);
    assert.equal(xssExpense.data.title.includes('<script>'), false, 'XSS payload must be sanitized');

    const traceRes = await req('/api/health', { method: 'TRACE' });
    assert.equal(traceRes.status, 405);

    // 9. SUPER_ADMIN role behaves with full Admin permissions & cannot be created via public signup
    const superAdminUser = await User.create({
      name: 'Hotel Owner',
      username: 'superowner',
      email: 'owner@royalstay.test',
      passwordHash: createdStaffRecord.passwordHash,
      role: 'SUPER_ADMIN',
      roleTitle: 'Super Admin',
      isActive: true,
      emailVerified: true,
    });
    const superToken = jwt.sign(
      { id: String(superAdminUser._id), role: 'SUPER_ADMIN', username: 'superowner', tv: 0, jti: 'super-jti-1' },
      JWT_SECRET,
      { expiresIn: '1h' }
    );
    assert.equal((await req('/api/settings', { token: superToken })).status, 200);
    assert.equal((await req('/api/auth/users', { token: superToken })).status, 200);
  });
});
