const {
  generateUniqueAutoChatId,
  normalizeChatId,
  normalizeEmail,
  normalizePhone,
} = require('../domain/chatId');
const { buildUserSearchIndex } = require('../services/chatIdService');

/**
 * Idempotent migration for existing BIT-CHATHUB users.
 * Preserves Firebase UID, contacts, conversations, stories, reels, and valid ChatIDs.
 */
const migrateAllUsers = async ({
  userRepository,
  lookupSecret,
  dryRun = false,
  logger = console,
}) => {
  const users = await userRepository.listAllUsers();
  const report = {
    total: users.length,
    migrated: 0,
    duplicatesResolved: 0,
    skipped: 0,
    dryRun,
  };

  // Sort deterministically by createdAt ascending so oldest account retains colliding legacy ChatID
  const ordered = [...users].sort((a, b) =>
    String(a.createdAt || '').localeCompare(String(b.createdAt || '')),
  );

  for (const user of ordered) {
    const uid = user.uid || user.firebaseUID;
    if (!uid) {
      report.skipped += 1;
      continue;
    }

    const updates = {};
    if (!user.uid) updates.uid = uid;
    if (!user.firebaseUID) updates.firebaseUID = uid;

    const resolvedName = (user.fullName || user.name || 'User').trim();
    if (!user.fullName) updates.fullName = resolvedName;
    if (!user.name) updates.name = resolvedName;

    if (user.profilePicture === undefined) {
      updates.profilePicture = user.avatar || '';
    }
    if (user.avatar === undefined) {
      updates.avatar = user.profilePicture || '';
    }

    const normEmail = normalizeEmail(user.email || '');
    if (normEmail && user.normalizedEmail !== normEmail) {
      updates.normalizedEmail = normEmail;
    }
    const normPhone = normalizePhone(user.mobileNumber || '');
    if (normPhone && user.normalizedPhone !== normPhone) {
      updates.normalizedPhone = normPhone;
    }
    if (user.mobileNumber === undefined) updates.mobileNumber = '';
    if (user.normalizedPhone === undefined) updates.normalizedPhone = normPhone;

    if (user.accountVisibility !== 'public' && user.accountVisibility !== 'private') {
      updates.accountVisibility = 'public';
    }
    if (typeof user.emailDiscoverable !== 'boolean') {
      updates.emailDiscoverable = false;
    }
    if (typeof user.phoneDiscoverable !== 'boolean') {
      updates.phoneDiscoverable = false;
    }
    if (typeof user.chatIdChanged !== 'boolean') {
      updates.chatIdChanged = false;
    }
    if (user.chatIdChangedAt === undefined) {
      updates.chatIdChangedAt = null;
    }

    let finalChatId = user.chatId || '';
    let finalNormChatId = normalizeChatId(finalChatId);

    const checkTakenForOther = async (candidate) => {
      const norm = normalizeChatId(candidate);
      const owner = await userRepository.findByChatId(norm);
      if (owner && (owner.uid || owner.firebaseUID) !== uid) return true;
      if (userRepository.isChatIdReservedOrHistorical) {
        // Check if held by someone else or historical
        const taken = await userRepository.isChatIdReservedOrHistorical(norm);
        if (taken && owner && (owner.uid || owner.firebaseUID) === uid) return false;
        return taken;
      }
      return false;
    };

    if (!finalChatId) {
      finalChatId = await generateUniqueAutoChatId(
        checkTakenForOther,
        resolvedName,
        normEmail,
      );
      finalNormChatId = normalizeChatId(finalChatId);
      updates.chatId = finalChatId;
      updates.normalizedChatId = finalNormChatId;
    } else {
      const existingHolder = await userRepository.findByChatId(finalNormChatId);
      const holderUid = existingHolder?.uid || existingHolder?.firebaseUID;
      if (holderUid && holderUid !== uid) {
        // Resolve legacy duplicate collision safely
        finalChatId = await generateUniqueAutoChatId(
          checkTakenForOther,
          resolvedName,
          normEmail,
        );
        finalNormChatId = normalizeChatId(finalChatId);
        updates.chatId = finalChatId;
        updates.normalizedChatId = finalNormChatId;
        updates.migratedDuplicateResolved = true;
        report.duplicatesResolved += 1;
      } else if (user.normalizedChatId !== finalNormChatId) {
        updates.normalizedChatId = finalNormChatId;
      }
    }

    const merged = { ...user, ...updates };
    if (!dryRun) {
      if (Object.keys(updates).length > 0) {
        updates.updatedAt = new Date().toISOString();
        await userRepository.update(uid, updates);
      }
      if (userRepository.reserveChatIdIfMissing && finalNormChatId) {
        await userRepository.reserveChatIdIfMissing({
          uid,
          chatId: finalChatId,
          normalizedChatId: finalNormChatId,
        });
      }
      if (userRepository.upsertSearchIndex) {
        await userRepository.upsertSearchIndex(uid, buildUserSearchIndex(merged, lookupSecret));
      }
    }

    if (Object.keys(updates).length > 0) {
      report.migrated += 1;
    } else {
      report.skipped += 1;
    }
  }

  logger.info?.(`Migration complete: ${JSON.stringify(report)}`);
  return report;
};

if (require.main === module) {
  require('../config/env');
  const { getFirestore, admin } = require('../infrastructure/firebaseAdmin');
  const { createUserRepository } = require('../repositories/userRepository');
  const dryRun = process.argv.includes('--dry-run');
  const userRepository = createUserRepository({ getFirestore, admin });
  migrateAllUsers({
    userRepository,
    lookupSecret: process.env.MOVIE_DOWNLOAD_SECRET || 'bitchathub-lookup-salt',
    dryRun,
  })
    .then((res) => {
      console.log('User migration summary:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}

module.exports = { migrateAllUsers };
