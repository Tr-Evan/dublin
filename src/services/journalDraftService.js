import { deleteDB, openDB } from "idb";

const database = openDB("triptogether-journal-drafts", 1, {
  upgrade(db) {
    if (!db.objectStoreNames.contains("drafts")) db.createObjectStore("drafts", { keyPath: "key" });
    if (!db.objectStoreNames.contains("migration-meta")) db.createObjectStore("migration-meta");
  },
});
const pendingSaves = new Map();
let readyDatabase;

async function getDatabase() {
  if (!readyDatabase) {
    readyDatabase = database.then(async (db) => {
      if (await db.get("migration-meta", "legacy-drafts-migrated")) return db;
      const legacyDb = await openDB("trip-journal-drafts", 1, {
        upgrade(oldDb) {
          if (!oldDb.objectStoreNames.contains("drafts")) oldDb.createObjectStore("drafts", { keyPath: "key" });
        },
      });
      const drafts = await legacyDb.getAll("drafts");
      for (const draft of drafts) {
        if (!(await db.get("drafts", draft.key))) await db.put("drafts", draft);
      }
      await db.put("migration-meta", true, "legacy-drafts-migrated");
      legacyDb.close();
      void deleteDB("trip-journal-drafts").catch((error) => {
        console.warn("Impossible de supprimer l’ancienne base de brouillons après sa migration.", error);
      });
      return db;
    });
  }
  return readyDatabase;
}

export async function getJournalDraft(key) {
  const draft = await (await getDatabase()).get("drafts", key);
  return Array.isArray(draft?.photos) ? draft.photos : [];
}

export async function saveJournalDraft(key, photos) {
  const pendingSave = (async () => (await getDatabase()).put("drafts", { key, photos }))();
  pendingSaves.set(key, pendingSave);
  try {
    await pendingSave;
  } finally {
    if (pendingSaves.get(key) === pendingSave) pendingSaves.delete(key);
  }
}

export async function clearJournalDraft(key) {
  await pendingSaves.get(key)?.catch(() => {});
  await (await getDatabase()).delete("drafts", key);
}
