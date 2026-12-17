const { ForbiddenError, NotFoundError, ValidationError } = require('../domain/errors');

const createUserService = ({
  userRepository,
  discoveryService,
  chatIdService,
  blockedUserRepository,
  mediaStorage,
  logger,
}) => {
  return {
    searchByChatId: async (searchQuery, requesterUid = null, extraParams = {}) => {
      if (discoveryService && requesterUid) {
        return discoveryService.searchUsers(requesterUid, { q: searchQuery, ...extraParams });
      }
      const normalized = searchQuery.toLowerCase().trim();
      const user = await userRepository.findByChatId(normalized);
      if (!user) return [];

      return [
        {
          name: user.fullName || user.name,
          fullName: user.fullName || user.name,
          chatId: user.chatId,
          avatar: user.profilePicture || user.avatar || '',
          accountVisibility: user.accountVisibility === 'private' ? 'private' : 'public',
          publicKey: user.publicKey || null,
        },
      ];
    },

    updateProfile: async (uid, { name, avatar, avatarFileId }) => {
      const existing = await userRepository.findByUid(uid);
      if (!existing) throw new NotFoundError('User not found');

      if (avatarFileId && existing.avatarFileId && existing.avatarFileId !== avatarFileId) {
        try {
          await mediaStorage.deleteFile(existing.avatarFileId);
        } catch (err) {
          logger?.warn('Failed to delete previous avatar from storage', {
            uid,
            oldFileId: existing.avatarFileId,
            error: err,
          });
        }
      }

      const updates = { updatedAt: new Date().toISOString() };
      if (name) {
        updates.name = name;
        updates.fullName = name;
      }
      if (avatar) {
        updates.avatar = avatar;
        updates.profilePicture = avatar;
      }
      if (avatarFileId) updates.avatarFileId = avatarFileId;

      await userRepository.update(uid, updates);
      const merged = { ...existing, ...updates };
      if (userRepository.upsertSearchIndex && chatIdService?.buildSearchIndex) {
        await userRepository.upsertSearchIndex(uid, chatIdService.buildSearchIndex(merged));
      }

      return {
        uid,
        name: merged.name || null,
        fullName: merged.fullName || merged.name || null,
        avatar: merged.avatar || null,
        profilePicture: merged.profilePicture || merged.avatar || null,
        avatarFileId: merged.avatarFileId || null,
      };
    },

    getContacts: async (uid) => {
      const contacts = await userRepository.listContacts(uid);
      if (contacts.length === 0) return [];

      const profileMap = await userRepository.findByUids(contacts.map((c) => c.uid));
      const blockedList = blockedUserRepository
        ? await blockedUserRepository.listBlockedByUser(uid)
        : [];
      const blockedSet = new Set(blockedList.map((b) => b.blockedUid));

      return contacts
        .filter((contact) => !blockedSet.has(contact.uid))
        .map((contact) => {
          const profile = profileMap.get(contact.uid) || {};
          return {
            ...contact,
            uid: contact.uid,
            firebaseUID: contact.uid,
            name: profile.fullName || profile.name || contact.name,
            chatId: profile.chatId || contact.chatId || null,
            accountVisibility: profile.accountVisibility === 'private' ? 'private' : 'public',
            avatar:
              profile.profilePicture ||
              profile.avatar ||
              contact.avatar ||
              `https://api.dicebear.com/7.x/avataaars/svg?seed=${contact.uid}`,
            publicKey: profile.publicKey || null,
          };
        });
    },

    addContact: async (uid, contactInput) => {
      const contactUid = contactInput.firebaseUID || contactInput.uid || contactInput.id;
      if (!contactUid) throw new ValidationError('Valid contact UID is required');
      if (contactUid === uid) throw new ValidationError('Cannot add yourself as a contact');

      const targetUser = await userRepository.findByUid(contactUid);
      if (!targetUser) throw new NotFoundError('Target user not found');

      if (blockedUserRepository) {
        const blockState = await blockedUserRepository.isBlockedBetween(uid, contactUid);
        if (blockState.blocked) {
          throw new ForbiddenError('Cannot add a blocked user as a contact');
        }
      }

      if (targetUser.accountVisibility === 'private') {
        // Private contacts require accepted request or existing contact entry
        const existing = await userRepository.listContacts(uid);
        const already = existing.some((c) => c.uid === contactUid);
        if (!already) {
          throw new ValidationError('Private accounts must accept a message request first');
        }
      }

      const record = {
        uid: contactUid,
        firebaseUID: contactUid,
        name: targetUser.fullName || targetUser.name || 'User',
        chatId: targetUser.chatId || null,
        avatar: targetUser.profilePicture || targetUser.avatar || '',
        addedAt: Date.now(),
      };

      await userRepository.upsertContact(uid, contactUid, record);
      return { contactUid, contact: record };
    },

    removeContact: async (uid, contactUid) => {
      await userRepository.deleteContact(uid, contactUid);
      return { contactUid };
    },
  };
};

module.exports = { createUserService };
