export const canViewGuide = (user, row, admin) => !!row &&
    (row.public === 1 || !!user && (row.owner === user.id || admin));
export const ownsGuide = (user, row, admin) => !!(user && row && (row.owner === user.id || admin));
export const teamLook = (user, row, admin) => !!(user && row && admin && row.owner &&
    row.owner !== user.id && row.public !== 1);

export function guideForResponse(guide, { admin = false, manual = false } = {}) {
    const copy = structuredClone(guide);
    if (!admin) for (const key of ['cost', 'model', 'check', 'billing']) delete copy[key];
    if (!manual) delete copy.manual;
    return copy;
}

// Express 4 does not forward rejected async handlers automatically.
export const asyncRoute = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(next);

// The current app has one server and one SQLite account database. Serialize saves and account deletion per person.
const accountOperations = new Map();
export function withAccountLock(userId, work) {
    const previous = accountOperations.get(userId) ?? Promise.resolve();
    const current = previous.catch(() => {}).then(work);
    accountOperations.set(userId, current);
    return current.finally(() => { if (accountOperations.get(userId) === current) accountOperations.delete(userId); });
}