const { getRtdb, getFirestore } = require('../infrastructure/firebaseAdmin');

const runMigration = async () => {
  const db = getRtdb();
  const firestore = getFirestore();
  if (!db || !firestore) {
    throw new Error('Firebase RTDB and Firestore must both be configured for migration');
  }

  console.log('Starting Data Migration: RTDB -> Firestore');
  const stats = { users: 0, contacts: 0, groups: 0 };

  const usersSnapshot = await db.ref('users').get();
  if (usersSnapshot.exists()) {
    const usersData = usersSnapshot.val();
    for (const uid of Object.keys(usersData)) {
      const legacyUser = usersData[uid];
      const userRef = firestore.collection('users').doc(uid);
      const userDoc = await userRef.get();
      if (!userDoc.exists) {
        await userRef.set({
          name: legacyUser.name || 'Legacy User',
          email: legacyUser.email || '',
          avatar: legacyUser.avatar || '',
          firebaseUID: uid,
          createdAt: new Date().toISOString(),
        });
        stats.users += 1;
      }

      if (legacyUser.contacts) {
        for (const contactId of Object.keys(legacyUser.contacts)) {
          const contactData = legacyUser.contacts[contactId];
          await userRef.collection('contacts').doc(contactId).set({
            ...contactData,
            uid: contactId,
            lastMessageTime: contactData.lastMessageTime || Date.now(),
          });
          stats.contacts += 1;
        }
      }
    }
  }

  const groupsSnapshot = await db.ref('groups').get();
  if (groupsSnapshot.exists()) {
    const groupsData = groupsSnapshot.val();
    for (const groupId of Object.keys(groupsData)) {
      const legacyGroup = groupsData[groupId];
      const groupRef = firestore.collection('groups').doc(groupId);
      const groupDoc = await groupRef.get();
      if (!groupDoc.exists) {
        await groupRef.set({
          id: groupId,
          name: legacyGroup.name || 'Legacy Group',
          members: legacyGroup.members || [],
          avatar: legacyGroup.avatar || '',
          createdAt: legacyGroup.createdAt || new Date().toISOString(),
          isLegacy: true,
        });
        stats.groups += 1;
      }
    }
  }

  return stats;
};

module.exports = { runMigration };
