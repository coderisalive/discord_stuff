const express = require('express');
const { validate } = require('../middleware/validate');
const { updateProfileSchema, addContactSchema } = require('../../domain/validators');
const { unifiedSearchQuerySchema } = require('../../domain/privacyValidators');

const createUserRoutes = ({ userController, protect, searchLimiter }) => {
  const router = express.Router();

  router.use(protect);

  if (searchLimiter) {
    router.get('/search', searchLimiter, validate(unifiedSearchQuerySchema, 'query'), userController.search);
  } else {
    router.get('/search', validate(unifiedSearchQuerySchema, 'query'), userController.search);
  }
  router.put('/profile', validate(updateProfileSchema), userController.updateProfile);
  router.get('/contacts', userController.getContacts);
  router.post('/contacts', validate(addContactSchema), userController.addContact);
  router.delete('/contacts/:contactUid', userController.removeContact);

  return router;
};

module.exports = { createUserRoutes };
