export function mapSettings(row) {
  if (!row) {
    return {
      hotelName: 'ROYAL STAY HOTEL',
      tagline: 'Your Comfort, Our Royal Hospitality.',
      currencySymbol: '₹',
      currencyCode: 'INR',
      checkInTime: '12:00',
      checkOutTime: '11:00',
      acRoomPrice: 2400,
      nonAcRoomPrice: 1600,
      taxEnabled: false,
      taxRatePercent: 12,
      idProofRetentionDays: 730,
      idProofAutoPurgeEnabled: false,
      idProofAuthorizedRoles: ['ADMIN', 'RECEPTIONIST'],
      expenseCategories: [
        'Electricity Bill', 'Water Bill', 'Grocery / Food', 'Employee Salary',
        'Internet / Wi-Fi', 'Laundry', 'Cleaning Supplies', 'Room Maintenance',
        'Repair Expenses', 'Hotel Supplies', 'Taxes and Government Charges', 'Other Expenses',
      ],
    };
  }
  return {
    _id: row.id,
    id: row.id,
    hotelName: row.hotel_name || 'ROYAL STAY HOTEL',
    tagline: row.tagline || 'Your Comfort, Our Royal Hospitality.',
    aboutSummary: row.about_summary || '',
    address: row.address || '',
    city: row.city || '',
    state: row.state || '',
    pinCode: row.pin_code || '',
    country: row.country || 'India',
    mapEmbedUrl: row.map_embed_url || '',
    email: row.email || '',
    contact: row.contact || '',
    whatsappNumber: row.whatsapp_number || '',
    logoPath: row.logo_storage_path || '',
    logoStoragePath: row.logo_storage_path || '',
    heroImagePath: row.hero_image_path || '',
    checkInTime: row.check_in_time || '12:00',
    checkOutTime: row.check_out_time || '11:00',
    currencySymbol: row.currency_symbol || '₹',
    currencyCode: row.currency_code || 'INR',
    acRoomPrice: Number(row.ac_room_price ?? 2400),
    nonAcRoomPrice: Number(row.non_ac_room_price ?? 1600),
    expenseCategories: Array.isArray(row.expense_categories) ? row.expense_categories : [],
    taxEnabled: Boolean(row.tax_enabled),
    taxRatePercent: Number(row.tax_rate_percent ?? 12),
    gstNumber: row.gst_number || '',
    invoicePrefix: row.invoice_prefix || 'RSH-INV',
    invoiceHeaderNote: row.invoice_header_note || '',
    invoiceFooterNote: row.invoice_footer_note || '',
    invoiceTerms: row.invoice_terms || '',
    autoConfirmOnlineBookings: Boolean(row.auto_confirm_online_bookings),
    onlineBookingEnabled: row.online_booking_enabled !== false,
    bookingPolicy: row.booking_policy || '',
    cancellationPolicy: row.cancellation_policy || '',
    faqs: Array.isArray(row.faqs) ? row.faqs : [],
    autoBackupEnabled: row.auto_backup_enabled !== false,
    backupIntervalHours: Number(row.backup_interval_hours ?? 24),
    lastBackupAt: row.last_backup_at || null,
    lastBackupStatus: row.last_backup_status || 'Never Run',
    idProofRetentionDays: Number(row.id_proof_retention_days ?? 730),
    idProofAutoPurgeEnabled: Boolean(row.id_proof_auto_purge_enabled),
    idProofAuthorizedRoles: Array.isArray(row.id_proof_authorized_roles)
      ? row.id_proof_authorized_roles
      : ['ADMIN', 'RECEPTIONIST'],
    aadhaarLegalAuthorization: Boolean(row.aadhaar_legal_authorization),
    aadhaarAuthorizationNote: row.aadhaar_authorization_note || '',
  };
}

export function mapStaff(row) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    name: row.full_name || row.username,
    fullName: row.full_name || row.username,
    username: row.username,
    email: row.email || '',
    phone: row.phone || '',
    role: row.role,
    roleTitle: row.role_title || row.role,
    isActive: row.is_active !== false,
    mustChangePassword: Boolean(row.must_change_password),
    lastLoginAt: row.last_login_at || null,
    lockUntil: row.lock_until || null,
    failedLoginAttempts: Number(row.failed_login_attempts || 0),
    createdAt: row.created_at,
  };
}

export function mapRoom(row, activeBooking = null) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    roomTypeId: row.room_type_id,
    roomNumber: row.room_number,
    floor: Number(row.floor ?? 1),
    floorName: row.floor_name || 'Floor 1',
    roomType: row.room_type || 'Standard Room',
    acType: row.ac_type || 'AC',
    bedType: row.bed_type || 'Double',
    pricePerNight: Number(row.price_per_night ?? 0),
    maxGuests: Number(row.max_guests ?? 2),
    status: row.status || 'Available',
    housekeepingStatus: row.housekeeping_status || 'Clean',
    currentBookingId: activeBooking ? mapBooking(activeBooking) : row.current_booking_id || null,
    amenities: Array.isArray(row.amenities) ? row.amenities : [],
    description: row.description || '',
    notes: row.notes || '',
    isActive: row.is_active !== false,
    isAvailableForDates: row.isAvailableForDates ?? (row.status !== 'Maintenance' && row.housekeeping_status !== 'Maintenance'),
  };
}

export function mapCustomerDocument(d) {
  if (!d) return null;
  return {
    _id: d.id,
    id: d.id,
    documentCode: d.document_code,
    customerId: d.customer_id,
    documentType: d.document_type,
    aadhaarMaskStatus: d.aadhaar_mask_status || 'Not Applicable',
    storageBucket: d.storage_bucket || 'documents',
    storagePath: d.storage_path,
    originalName: d.original_name || '',
    fileFormat: d.file_format || '',
    mimeType: d.mime_type || '',
    sizeBytes: Number(d.size_bytes ?? 0),
    uploadDate: d.upload_date || d.created_at,
    uploadedByName: d.uploaded_by_name || '',
    verificationStatus: d.verification_status || 'Pending',
    verifiedAt: d.verified_at || null,
    isDeleted: Boolean(d.is_deleted),
    deletedAt: d.deleted_at || null,
    deletedByName: d.deleted_by_name || '',
    deletionReason: d.deletion_reason || '',
  };
}

export function mapCustomer(row, docs = null) {
  if (!row) return null;
  const activeDocs = Array.isArray(docs) ? docs.filter((d) => !d.is_deleted).map(mapCustomerDocument) : undefined;
  return {
    _id: row.id,
    id: row.id,
    customerCode: row.customer_code || '',
    fullName: row.full_name,
    mobile: row.mobile,
    alternateMobile: row.alternate_mobile || '',
    email: row.email || '',
    address: row.address || '',
    city: row.city || '',
    state: row.state || '',
    pinCode: row.pin_code || '',
    nationality: row.nationality || 'Indian',
    idProofType: row.id_proof_type || 'Aadhaar Card',
    idProofNumber: row.id_proof_number || '',
    idProofNumberMasked: row.id_proof_number_masked || row.id_proof_number || '',
    idDocumentPath: row.id_document_path || '',
    idDocumentOriginalName: row.id_document_original_name || '',
    idDocumentMimeType: row.id_document_mime_type || '',
    consentObtained: row.consent_obtained !== false,
    adults: Number(row.adults ?? 1),
    children: Number(row.children ?? 0),
    notes: row.notes || '',
    totalVisits: Number(row.total_visits ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(activeDocs !== undefined ? { documents: activeDocs } : {}),
  };
}

export function mapServiceCharge(s) {
  if (!s) return null;
  return {
    _id: s.id,
    id: s.id,
    bookingId: s.booking_id,
    roomNumber: s.room_number,
    category: s.category,
    description: s.description,
    quantity: Number(s.quantity ?? 1),
    unitPrice: Number(s.unit_price ?? 0),
    total: Number(s.total ?? 0),
    addedByName: s.added_by_name || '',
    createdAt: s.created_at,
  };
}

export function mapBooking(row, customerObj = null, roomObj = null) {
  if (!row) return null;
  const cust = customerObj || (row.customers ? mapCustomer(row.customers) : null);
  return {
    _id: row.id,
    id: row.id,
    bookingCode: row.booking_code,
    bookingSource: row.booking_source || 'Reception',
    bookingType: row.booking_type || 'Reservation',
    customerId: cust || (row.customer_id ? { _id: row.customer_id, fullName: row.guest_name_snapshot, mobile: row.guest_mobile_snapshot, email: row.guest_email_snapshot } : null),
    roomId: roomObj ? mapRoom(roomObj) : row.room_id,
    roomTypeId: row.room_type_id,
    roomNumber: row.room_number || '',
    roomType: row.room_type || 'Standard Room',
    acType: row.ac_type || 'AC',
    checkInDate: row.check_in_date,
    expectedCheckOutDate: row.expected_check_out_date,
    actualCheckInAt: row.actual_check_in_at || null,
    actualCheckOutAt: row.actual_check_out_at || null,
    checkInTimeStr: row.check_in_time_str || '12:00',
    expectedCheckOutTimeStr: row.expected_check_out_time_str || '11:00',
    adults: Number(row.adults ?? 1),
    children: Number(row.children ?? 0),
    nights: Number(row.nights ?? 1),
    roomRatePerNight: Number(row.room_rate_per_night ?? 0),
    roomCharges: Number(row.room_charges ?? 0),
    extraChargesTotal: Number(row.extra_charges_total ?? 0),
    discount: Number(row.discount ?? 0),
    taxAmount: Number(row.tax_amount ?? 0),
    totalAmount: Number(row.total_amount ?? 0),
    advanceAmount: Number(row.advance_amount ?? 0),
    paidAmount: Number(row.paid_amount ?? 0),
    refundedAmount: Number(row.refunded_amount ?? 0),
    remainingAmount: Number(row.remaining_amount ?? 0),
    paymentStatus: row.payment_status || 'Unpaid',
    status: row.status || 'Reserved',
    guestNameSnapshot: row.guest_name_snapshot || cust?.fullName || '',
    guestMobileSnapshot: row.guest_mobile_snapshot || cust?.mobile || '',
    guestEmailSnapshot: row.guest_email_snapshot || cust?.email || '',
    specialInstructions: row.special_instructions || '',
    cancellationRequestReason: row.cancellation_request_reason || '',
    rejectionReason: row.rejection_reason || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapTransaction(row) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    transactionCode: row.transaction_code,
    transactionId: row.transaction_code,
    bookingId: row.booking_id,
    bookingCode: row.booking_code,
    customerId: row.customer_id,
    customerName: row.customer_name,
    roomNumber: row.room_number || '',
    paymentDate: row.payment_date,
    paymentTimeStr: row.payment_time_str || '',
    amount: Number(row.amount ?? 0),
    paymentType: row.payment_type || 'Partial',
    paymentMethod: row.payment_method,
    referenceNumber: row.reference_number || '',
    status: row.status || 'Completed',
    notes: row.notes || '',
    handledByName: row.handled_by_name || '',
    createdAt: row.created_at,
  };
}

export function mapInvoice(row) {
  if (!row) return null;
  const creditNotes = Array.isArray(row.credit_notes) ? row.credit_notes.map((note) => ({
    id: note.id,
    creditNoteNumber: note.credit_note_number,
    amount: Number(note.amount ?? 0),
    reason: note.reason || '',
    issuedAt: note.issued_at,
  })) : [];
  const grandTotal = Number(row.grand_total ?? 0);
  const creditTotal = creditNotes.reduce((sum, note) => sum + note.amount, 0);
  const currentNetPaid = Number(row.current_net_paid ?? row.total_paid ?? 0);
  return {
    _id: row.id,
    id: row.id,
    invoiceNumber: row.invoice_number,
    bookingId: row.booking_id,
    bookingCode: row.booking_code,
    customerId: row.customer_id,
    customerSnapshot: row.customer_snapshot || {},
    hotelSnapshot: row.hotel_snapshot || {},
    roomNumber: row.room_number,
    roomType: row.room_type,
    checkInAt: row.check_in_at,
    checkOutAt: row.check_out_at,
    nights: Number(row.nights ?? 1),
    roomRatePerNight: Number(row.room_rate_per_night ?? 0),
    roomCharges: Number(row.room_charges ?? 0),
    services: Array.isArray(row.services) ? row.services : [],
    extraChargesTotal: Number(row.extra_charges_total ?? 0),
    discount: Number(row.discount ?? 0),
    taxRatePercent: Number(row.tax_rate_percent ?? 0),
    taxAmount: Number(row.tax_amount ?? 0),
    grandTotal,
    creditNotes,
    creditTotal,
    adjustedGrandTotal: Math.max(0, grandTotal - creditTotal),
    advancePaid: Number(row.advance_paid ?? 0),
    totalPaid: currentNetPaid,
    remainingBalance: Math.max(0, grandTotal - creditTotal - currentNetPaid),
    paymentMethodSummary: row.payment_method_summary || '',
    transactionReferences: Array.isArray(row.transaction_references) ? row.transaction_references : [],
    transactionRefs: Array.isArray(row.transaction_references) ? row.transaction_references : [],
    pdfStoragePath: row.pdf_storage_path || '',
    issuedByName: row.issued_by_name || '',
    issuedAt: row.issued_at || row.created_at,
  };
}

export function mapExpense(row) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    expenseCode: row.expense_code,
    title: row.title,
    category: row.category,
    amount: Number(row.amount ?? 0),
    expenseDate: row.expense_date,
    expenseDateISO: row.expense_date_iso,
    monthKey: row.month_key,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    paidAt: row.paid_at,
    paidByName: row.paid_by_name || '',
    recordedByName: row.recorded_by_name || '',
    vendorName: row.vendor_name || '',
    receiptStorageReference: row.receipt_storage_path || '',
    receiptStorageBucket: row.receipt_storage_bucket || 'expense-receipts',
    receiptOriginalName: row.receipt_original_name || '',
    receiptMimeType: row.receipt_mime_type || '',
    receiptSizeBytes: Number(row.receipt_size_bytes ?? 0),
    notes: row.notes || '',
    isRecurring: Boolean(row.is_recurring),
    recurringRuleId: row.recurring_rule_id || null,
    createdAt: row.created_at,
  };
}

export function mapRecurringExpense(row) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    ruleCode: row.rule_code,
    title: row.title,
    category: row.category,
    amount: Number(row.amount ?? 0),
    dueDayOfMonth: Number(row.due_day_of_month ?? 1),
    paymentMethod: row.payment_method,
    vendorName: row.vendor_name || '',
    notes: row.notes || '',
    reminderEnabled: row.reminder_enabled !== false,
    isActive: row.is_active !== false,
    lastGeneratedMonth: row.last_generated_month || '',
    createdByName: row.created_by_name || '',
    createdAt: row.created_at,
  };
}

export function mapCashRegister(row, cashExpenses = []) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    dateKey: row.date_key,
    openingCashBalance: Number(row.opening_cash_balance ?? 0),
    cashReceived: Number(row.cash_received ?? 0),
    upiReceived: Number(row.upi_received ?? 0),
    cardReceived: Number(row.card_received ?? 0),
    bankTransferReceived: Number(row.bank_transfer_received ?? 0),
    refunds: Number(row.refunds ?? 0),
    totalExpenses: Number(row.total_expenses ?? 0),
    closingCashBalance: Number(row.closing_cash_balance ?? 0),
    status: row.status || 'Open',
    openedByName: row.opened_by_name || '',
    closedByName: row.closed_by_name || '',
    closedAt: row.closed_at || null,
    notes: row.notes || '',
    expenses: (cashExpenses || []).map((e) => ({
      _id: e.id,
      title: e.title,
      amount: Number(e.amount ?? 0),
      notes: e.notes || '',
      addedByName: e.added_by_name || '',
      addedAt: e.added_at,
    })),
  };
}

export function mapHousekeepingLog(row) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    roomId: row.room_id,
    roomNumber: row.room_number,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    notes: row.notes || '',
    updatedByName: row.updated_by_name || '',
    createdAt: row.created_at,
  };
}

export function mapBackupRecord(row) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    backupCode: row.backup_code,
    triggerType: row.trigger_type,
    status: row.status,
    fileName: row.file_name,
    storagePath: row.storage_path || '',
    sizeBytes: Number(row.size_bytes ?? 0),
    checksumSha256: row.checksum_sha256 || '',
    counts: row.counts || {},
    createdByName: row.created_by_name || 'System',
    errorMessage: row.error_message || '',
    createdAt: row.created_at,
  };
}
