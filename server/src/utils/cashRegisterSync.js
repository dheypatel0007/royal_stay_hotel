const Transaction = require('../models/Transaction');
const CashRegister = require('../models/CashRegister');
const { toDateKeyISO } = require('./bookingMath');

async function computeDailyRegisterTotals(dateKey = toDateKeyISO()) {
  const allTxns = await Transaction.find({});
  const dayTxns = allTxns.filter((t) => toDateKeyISO(t.paymentDate) === dateKey);

  let cashReceived = 0;
  let upiReceived = 0;
  let cardReceived = 0;
  let bankTransferReceived = 0;
  let refunds = 0;

  for (const txn of dayTxns) {
    const amt = Number(txn.amount) || 0;
    if (txn.status === 'Refunded' || txn.paymentType === 'Refund') {
      refunds += amt;
      continue;
    }
    if (txn.status !== 'Completed') continue;

    if (txn.paymentMethod === 'Cash') {
      cashReceived += amt;
    } else if (['UPI', 'Google Pay', 'PhonePe', 'Paytm'].includes(txn.paymentMethod)) {
      upiReceived += amt;
    } else if (['Debit Card', 'Credit Card'].includes(txn.paymentMethod)) {
      cardReceived += amt;
    } else if (txn.paymentMethod === 'Bank Transfer') {
      bankTransferReceived += amt;
    }
  }

  let register = await CashRegister.findOne({ dateKey });
  if (!register) {
    // Carry forward closing cash balance from previous register if exists
    const prevRegisters = (await CashRegister.find({})).sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1));
    const latestPrev = prevRegisters.find((r) => r.dateKey < dateKey);
    const openingCashBalance = latestPrev ? Number(latestPrev.closingCashBalance) || 0 : 0;

    register = await CashRegister.create({
      dateKey,
      openingCashBalance,
      cashReceived,
      upiReceived,
      cardReceived,
      bankTransferReceived,
      refunds,
      expenses: [],
      totalExpenses: 0,
      closingCashBalance: Math.max(0, openingCashBalance + cashReceived - refunds),
      status: 'Open',
      openedByName: 'System',
    });
  } else {
    const totalExpenses = (register.expenses || []).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    register.cashReceived = cashReceived;
    register.upiReceived = upiReceived;
    register.cardReceived = cardReceived;
    register.bankTransferReceived = bankTransferReceived;
    register.refunds = refunds;
    register.totalExpenses = totalExpenses;
    register.closingCashBalance =
      (Number(register.openingCashBalance) || 0) + cashReceived - refunds - totalExpenses;
    await register.save();
  }

  return { register, transactions: dayTxns };
}

module.exports = {
  computeDailyRegisterTotals,
};
