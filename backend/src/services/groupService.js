const { v4: uuidv4 } = require('uuid');
const { formatLastMessagePreview } = require('../domain/messagePreview');
const { ForbiddenError, NotFoundError, ValidationError } = require('../domain/errors');
const { normalizeChatId } = require('../domain/chatId');

const createGroupService = ({ groupRepository, userRepository, privacyService }) => {
  const assertMember = async (groupId, uid) => {
    const group = await groupRepository.findById(groupId);
    if (!group) throw new NotFoundError('Group not found');
    if (!Array.isArray(group.members) || !group.members.includes(uid)) {
      throw new ForbiddenError('You are not a member of this group');
    }
    return group;
  };

  return {
    createGroup: async (creatorUid, { name, members, keyMap }) => {
      const uniqueMembers = [...new Set([...members, creatorUid])];
      const existingUsers = await userRepository.findByUids(uniqueMembers);

      const validMembers = uniqueMembers.filter((uid) => existingUsers.has(uid));
      if (!validMembers.includes(creatorUid)) {
        throw new ValidationError('Creator profile not found');
      }

      const now = Date.now();
      const groupId = `group_${uuidv4()}`;
      const avatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(name)}`;

      const groupData = {
        id: groupId,
        name,
        avatar,
        createdBy: creatorUid,
        createdAt: now,
        members: validMembers,
      };

      const groupSummary = {
        id: groupId,
        name,
        avatar,
        isGroup: true,
        lastMessage: 'Group created!',
        lastMessageTime: now,
        unread: 0,
      };

      await groupRepository.createGroup({ groupData, groupSummary, keyMap });
      return { group: groupSummary, members: validMembers };
    },

    getUserGroups: async (uid) => {
      return groupRepository.listUserGroups(uid);
    },

    getGroupMembers: async (requesterUid, groupId) => {
      const group = await assertMember(groupId, requesterUid);
      const memberMap = await userRepository.findByUids(group.members || []);

      return (group.members || [])
        .map((memberUid) => {
          const userData = memberMap.get(memberUid);
          if (!userData) return null;
          return {
            uid: memberUid,
            name: userData.name || userData.email,
            email: userData.email,
            chatId: userData.chatId || null,
            avatar:
              userData.avatar ||
              `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                userData.name || userData.email || memberUid,
              )}`,
          };
        })
        .filter(Boolean);
    },

    addGroupMember: async (requesterUid, groupId, { newMemberUid, chatId, wrappedKey }) => {
      const group = await assertMember(groupId, requesterUid);
      let resolvedUid = newMemberUid;
      let targetUser = null;

      if (chatId && !resolvedUid) {
        targetUser = await userRepository.findByChatId(normalizeChatId(chatId));
        resolvedUid = targetUser?.uid || targetUser?.firebaseUID;
      } else if (resolvedUid) {
        targetUser = await userRepository.findByUid(resolvedUid);
      }

      if (!targetUser || !resolvedUid) throw new NotFoundError('Target user not found');

      if (privacyService) {
        await privacyService.canUsersInteract(requesterUid, resolvedUid, { targetUser });
      }

      if (group.members.includes(resolvedUid)) {
        return { newMemberUid: resolvedUid, alreadyMember: true, members: group.members };
      }

      const groupSummary = {
        id: groupId,
        name: group.name,
        avatar: group.avatar,
        isGroup: true,
        lastMessage: 'Added to group',
        lastMessageTime: Date.now(),
        unread: 0,
      };

      await groupRepository.addMember({
        groupId,
        newMemberUid: resolvedUid,
        groupSummary,
        wrappedKey,
        wrapperUid: requesterUid,
      });

      return {
        newMemberUid: resolvedUid,
        alreadyMember: false,
        members: [...group.members, resolvedUid],
        addedUser: {
          uid: resolvedUid,
          name: targetUser.fullName || targetUser.name || 'User',
          chatId: targetUser.chatId || null,
          avatar: targetUser.profilePicture || targetUser.avatar || '',
          publicKey: targetUser.publicKey || null,
        },
      };
    },

    getGroupKey: async (uid, groupId) => {
      await assertMember(groupId, uid);
      const keyData = await groupRepository.getMemberKey(groupId, uid);
      if (!keyData) {
        throw new NotFoundError('E2EE key not found for this user in this group');
      }

      const wrapper = keyData.wrapperUid
        ? await userRepository.findByUid(keyData.wrapperUid)
        : null;

      return {
        ...keyData,
        wrapperPublicKey: wrapper ? wrapper.publicKey || null : null,
      };
    },

    sendGroupMessage: async (senderUid, payload) => {
      const {
        groupId,
        text,
        encryptedText,
        iv,
        imageUrl,
        audioUrl,
        stickerUrl,
        animationType,
        messageType,
        clientMessageId,
        tempId,
        isViewOnce,
      } = payload;

      const group = await assertMember(groupId, senderUid);
      const sender = await userRepository.findByUid(senderUid);

      const dedupId = clientMessageId || tempId || null;
      if (dedupId) {
        const existing = await groupRepository.findMessageByClientId(groupId, dedupId);
        if (existing) {
          return { group, message: existing, duplicate: true };
        }
      }

      const isEncrypted = Boolean(encryptedText);
      const resolvedType = messageType || (imageUrl ? 'image' : audioUrl ? 'audio' : 'text');

      const messageData = {
        senderId: senderUid,
        senderName: sender?.name || payload.senderName || 'User',
        clientMessageId: dedupId,
        text: isEncrypted ? null : text || null,
        encryptedText: encryptedText || null,
        iv: iv || null,
        isEncrypted,
        imageUrl: imageUrl || null,
        audioUrl: audioUrl || null,
        stickerUrl: stickerUrl || null,
        animationType: animationType || 'static',
        messageType: resolvedType,
        ...(payload.type ? { type: payload.type } : {}),
        ...(payload.roomId ? { roomId: payload.roomId } : {}),
        ...(payload.roomCode ? { roomCode: payload.roomCode } : {}),
        timestamp: Date.now(),
        isViewOnce: Boolean(isViewOnce),
        isOpened: false,
      };

      const lastMessagePreview = formatLastMessagePreview({
        text,
        isEncrypted,
        messageType: resolvedType,
        imageUrl,
        audioUrl,
      });

      const saved = await groupRepository.createMessageAndSyncMembers({
        groupId,
        messageData,
        memberUids: group.members || [],
        lastMessagePreview,
      });

      return { group, message: saved, duplicate: false };
    },

    getGroupMessages: async (uid, groupId, { limit = 50, before = null } = {}) => {
      await assertMember(groupId, uid);

      const meta = await userRepository.getChatMeta(uid, groupId);
      const clearedAt = meta.clearedAt || 0;
      const deletedMap = meta.deletedMessages || {};

      const rawMessages = await groupRepository.listMessages(groupId, {
        limit,
        before,
        clearedAt,
      });

      return rawMessages.filter((m) => !deletedMap[m.id]);
    },

    clearGroupMessages: async (uid, groupId) => {
      await assertMember(groupId, uid);
      await userRepository.setClearedAt(uid, groupId, Date.now());
    },

    deleteGroupMessage: async (uid, groupId, messageId, type) => {
      await assertMember(groupId, uid);

      if (type === 'local') {
        await userRepository.markMessageDeletedLocally(uid, groupId, messageId);
        return { deletedGlobally: false };
      }

      const existing = await groupRepository.getMessageById(groupId, messageId);
      if (!existing) throw new NotFoundError('Message not found');
      if (existing.senderId !== uid) {
        throw new ForbiddenError('Only the sender can delete a message for everyone');
      }

      await groupRepository.deleteMessage(groupId, messageId);
      return { deletedGlobally: true };
    },

    markMessageOpened: async (uid, { groupId, messageId }) => {
      await assertMember(groupId, uid);
      const msg = await groupRepository.getMessageById(groupId, messageId);
      if (!msg) throw new NotFoundError('Message not found');

      if (msg.senderId === uid) {
        throw new ForbiddenError('Sender cannot burn their own view-once message');
      }

      if (!msg.isOpened) {
        await groupRepository.markMessageOpened(groupId, messageId, {
          isOpened: true,
          imageUrl: null,
          audioUrl: null,
          text: msg.isViewOnce ? 'Message Viewed' : msg.text,
          encryptedText: null,
          iv: null,
        });
      }
      return { groupId, messageId };
    },

    assertMember,
  };
};

module.exports = { createGroupService };
