const { sendSuccess } = require('../response');

const createUserController = ({ userService, discoveryService }) => ({
  search: async (req, res) => {
    if (discoveryService) {
      const { results, nextCursor } = await discoveryService.searchUsers(req.user.uid, req.query);
      return sendSuccess(res, results, {
        meta: {
          limit: req.query.limit || 15,
          nextCursor,
        },
      });
    }
    const users = await userService.searchByChatId(req.query.q || req.query.query, req.user.uid);
    return sendSuccess(res, Array.isArray(users) ? users : users.results || []);
  },

  updateProfile: async (req, res) => {
    const updated = await userService.updateProfile(req.user.uid, req.body);
    return sendSuccess(res, updated);
  },

  getContacts: async (req, res) => {
    const contacts = await userService.getContacts(req.user.uid);
    return sendSuccess(res, contacts);
  },

  addContact: async (req, res) => {
    const result = await userService.addContact(req.user.uid, req.body.contact);
    return sendSuccess(res, result, { statusCode: 201 });
  },

  removeContact: async (req, res) => {
    const result = await userService.removeContact(req.user.uid, req.params.contactUid);
    return sendSuccess(res, result);
  },
});

module.exports = { createUserController };
