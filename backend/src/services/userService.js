const { NotFoundError, ValidationError } = require('../domain/errors');

const createUserService = ({ userRepository, mediaStorage, logger }) => {
  return {
    searchByChatId: async (searchQuery) => {
      const normalized = searchQuery.toLowerCase().trim();
      const user = await userRepository.findByChatId(normalized);
      if (!user) return [];

      return [
        {
          name: user.name,
          chatId: user.chatId,
          avatar: user.avatar || '',
          firebaseUID: user.firebaseUID || user.uid,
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

      const updates = {};
      if (name) updates.name = name;
      if (avatar) updates.avatar = avatar;
      if (avatarFileId) updates.avatarFileId = avatarFileId;

      await userRepository.update(uid, updates);

      return {
        uid,
        name: updates.name || existing.name || null,
        avatar: updates.avatar || existing.avatar || null,
        avatarFileId: updates.avatarFileId || existing.avatarFileId || null,
      };
    },

    getContacts: async (uid) => {
      const contacts = await userRepository.listContacts(uid);
      if (contacts.length === 0) return [];

      const profileMap = await userRepository.findByUids(contacts.map((c) => c.uid));

      return contacts.map((contact) => {
        const profile = profileMap.get(contact.uid) || {};
        return {
          ...contact,
          uid: contact.uid,
          firebaseUID: contact.uid,
          name: profile.name || contact.name,
          email: profile.email || contact.email || '',
          chatId: profile.chatId || contact.chatId || null,
          avatar:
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

      const record = {
        uid: contactUid,
        firebaseUID: contactUid,
        name: targetUser.name || contactInput.name || 'User',
        email: targetUser.email || contactInput.email || '',
        avatar: targetUser.avatar || contactInput.avatar || '',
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
