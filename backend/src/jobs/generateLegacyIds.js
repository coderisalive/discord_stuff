const { getFirestore } = require('../infrastructure/firebaseAdmin');
const { createUserRepository } = require('../repositories/userRepository');
const { generateUniqueChatId } = require('../domain/chatId');

const runMigration = async () => {
  const db = getFirestore();
  if (!db) {
    throw new Error('Firebase Admin is not configured');
  }

  const userRepository = createUserRepository({ getFirestore });
  const usersSnap = await db.collection('users').get();
  let updated = 0;

  for (const doc of usersSnap.docs) {
    const data = doc.data();
    if (!data.chatId) {
      const chatId = await generateUniqueChatId(
        (candidate) => userRepository.chatIdExists(candidate),
        data.name,
        data.email,
      );
      await doc.ref.update({ chatId });
      updated += 1;
    }
  }

  console.log(`Migration complete: ${updated} users updated.`);
  return updated;
};

if (require.main === module) {
  runMigration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { runMigration };
