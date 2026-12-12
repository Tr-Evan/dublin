/** Solde de chaque voyageur sur les dépenses divisées : positif = on lui doit (les proches n'y participent pas). */
export function getBalances(expenses, members) {
  const travelers = members.filter(({ role }) => role !== "relative");
  const balances = new Map(travelers.map(({ user_id }) => [user_id, 0]));
  if (!travelers.length) return balances;
  let totalShared = 0;
  expenses.filter((expense) => expense.is_shared && !expense.is_reimbursement).forEach((expense) => {
    if (!balances.has(expense.payer_id)) return;
    const amount = Number(expense.amount);
    balances.set(expense.payer_id, balances.get(expense.payer_id) + amount);
    totalShared += amount;
  });
  const share = totalShared / travelers.length;
  balances.forEach((balance, userId) => balances.set(userId, balance - share));
  expenses.filter((expense) => expense.is_reimbursement).forEach((expense) => {
    const amount = Number(expense.amount);
    if (balances.has(expense.payer_id)) balances.set(expense.payer_id, balances.get(expense.payer_id) + amount);
    if (balances.has(expense.reimbursed_to)) balances.set(expense.reimbursed_to, balances.get(expense.reimbursed_to) - amount);
  });

  return balances;
}

/** Remboursement à effectuer en priorité : le plus gros débiteur vers le plus gros créancier. */
export function getSettlement(expenses, members) {
  const balances = getBalances(expenses, members);
  if (!balances.size) return { amount: 0, message: "Aucun voyageur ne peut être réparti.", debtor: null, creditor: null };

  const debtors = [...balances].filter(([, balance]) => balance < -0.01).sort((a, b) => a[1] - b[1]);
  const creditors = [...balances].filter(([, balance]) => balance > 0.01).sort((a, b) => b[1] - a[1]);
  if (!debtors.length || !creditors.length) return { amount: 0, message: "Les comptes sont équilibrés.", debtor: null, creditor: null };
  const amount = Math.round(Math.min(-debtors[0][1], creditors[0][1]) * 100) / 100;
  return { amount, debtor: debtors[0][0], creditor: creditors[0][0] };
}
