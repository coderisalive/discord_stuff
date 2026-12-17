import { apiClient, unwrapResponse, normalizeAxiosError } from './apiClient';
import { env } from '../config/env';

const request = async (promise) => {
  try {
    const res = await promise;
    return unwrapResponse(res).data;
  } catch (err) {
    throw normalizeAxiosError(err);
  }
};

export const authApi = {
  resolveIdentifier: (identifier) =>
    request(apiClient.post('/auth/resolve-identifier', { identifier })),
  loginWithChatId: ({ identifier, password }) =>
    request(apiClient.post('/auth/login-with-chatid', { identifier, password })),
  requestSignupOtps: (payload) => request(apiClient.post('/auth/signup/send-otp', payload)),
  verifySignupEmailOtp: (payload) => request(apiClient.post('/auth/signup/verify-email', payload)),
  verifySignupMobileOtp: (payload) => request(apiClient.post('/auth/signup/verify-phone', payload)),
  resendSignupOtp: ({ sessionId, channel }) => {
    if (channel === 'email') {
      return request(apiClient.post('/auth/signup/resend-email-otp', { sessionId }));
    }
    if (channel === 'phone' || channel === 'sms') {
      return request(apiClient.post('/auth/signup/resend-phone-otp', { sessionId }));
    }
    return request(apiClient.post('/auth/signup/resend-otp', { sessionId, channel }));
  },
  completeVerifiedSignup: (payload) => request(apiClient.post('/auth/signup/complete', payload)),
  syncUser: (payload = {}) => request(apiClient.post('/auth/sync', payload)),
  getMe: () => request(apiClient.get('/auth/me')),
  changePassword: (payload) => request(apiClient.put('/auth/change-password', payload)),
};

export const userApi = {
  searchByChatId: (queryOrParams, options = {}) => {
    const params =
      typeof queryOrParams === 'string' ? { q: queryOrParams } : queryOrParams || {};
    return request(apiClient.get('/users/search', { params, signal: options.signal }));
  },
  searchUsers: (params, options = {}) =>
    request(apiClient.get('/users/search', { params, signal: options.signal })),
  updateProfile: (updates) => request(apiClient.put('/users/profile', updates)),
  getContacts: () => request(apiClient.get('/users/contacts')),
  addContact: (contact) => request(apiClient.post('/users/contacts', { contact })),
  removeContact: (contactUid) => request(apiClient.delete(`/users/contacts/${contactUid}`)),
};

export const chatIdApi = {
  checkAvailability: (chatId) =>
    request(apiClient.get('/chat-id/availability', { params: { chatId } })),
  changeChatId: (newChatId) => request(apiClient.put('/chat-id', { newChatId })),
};

export const privacyApi = {
  getPrivacy: () => request(apiClient.get('/privacy')),
  updatePrivacy: (payload) => request(apiClient.put('/privacy', payload)),
  listBlocked: () => request(apiClient.get('/privacy/blocked')),
  blockUser: (payload) => request(apiClient.post('/privacy/block', payload)),
  unblockUser: (targetUid) => request(apiClient.delete(`/privacy/block/${targetUid}`)),
};

export const conversationApi = {
  startDirect: (payload) => request(apiClient.post('/conversations/direct', payload)),
};

export const messageRequestApi = {
  listRequests: (params = {}) => request(apiClient.get('/message-requests', { params })),
  sendRequest: (payload) => request(apiClient.post('/message-requests', payload)),
  respond: (requestId, action) =>
    request(apiClient.post(`/message-requests/${requestId}/respond`, { action })),
};

export const chatApi = {
  getMessages: async (chatId, { limit = 50, before } = {}) => {
    try {
      const res = await apiClient.get(`/messages/${chatId}`, {
        params: { limit, ...(before ? { before } : {}) },
      });
      return unwrapResponse(res);
    } catch (err) {
      throw normalizeAxiosError(err);
    }
  },
  clearChat: (chatId) => request(apiClient.delete(`/messages/${chatId}`)),
  deleteMessage: (chatId, messageId, type) =>
    request(apiClient.delete(`/messages/${chatId}/${messageId}/${type}`)),
  resetUnread: (contactId) =>
    request(apiClient.post('/messages/reset-unread', { contactId })),
};

export const groupApi = {
  createGroup: (payload) => request(apiClient.post('/groups', payload)),
  getGroups: () => request(apiClient.get('/groups')),
  getMembers: (groupId) => request(apiClient.get(`/groups/${groupId}/members`)),
  addMember: (groupId, payload) =>
    request(apiClient.post(`/groups/${groupId}/members`, payload)),
  getKey: (groupId) => request(apiClient.get(`/groups/${groupId}/key`)),
  getMessages: async (groupId, { limit = 50, before } = {}) => {
    try {
      const res = await apiClient.get(`/groups/${groupId}/messages`, {
        params: { limit, ...(before ? { before } : {}) },
      });
      return unwrapResponse(res);
    } catch (err) {
      throw normalizeAxiosError(err);
    }
  },
  clearMessages: (groupId) => request(apiClient.delete(`/groups/${groupId}/messages`)),
  deleteMessage: (groupId, messageId, type) =>
    request(apiClient.delete(`/groups/${groupId}/messages/${messageId}/${type}`)),
};

export const uploadApi = {
  uploadMedia: (fileOrBlob, { fileName, skipTrack = false } = {}) => {
    const formData = new FormData();
    if (fileName) {
      formData.append('image', fileOrBlob, fileName);
    } else {
      formData.append('image', fileOrBlob);
    }

    return request(
      apiClient.post('/upload', formData, {
        params: skipTrack ? { skipTrack: 'true' } : undefined,
        headers: { 'Content-Type': 'multipart/form-data' },
      }),
    );
  },
};

export const giphyApi = {
  fetchGifs: async (query = 'trending') => {
    if (!env.giphyApiKey) return [];
    const base = 'https://api.giphy.com/v1/gifs';
    const url =
      query === 'trending'
        ? `${base}/trending?api_key=${encodeURIComponent(env.giphyApiKey)}&limit=20&rating=g`
        : `${base}/search?api_key=${encodeURIComponent(env.giphyApiKey)}&q=${encodeURIComponent(
            query,
          )}&limit=20&rating=g`;
    const res = await fetch(url);
    const json = await res.json();
    return json?.data || [];
  },
};
