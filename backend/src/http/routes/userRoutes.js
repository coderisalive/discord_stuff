const express = require('express');
const { validate } = require('../middleware/validate');
const {
  updateProfileSchema,
  addContactSchema,
  searchUsersQuerySchema,
} = require('../../domain/validators');

const createUserRoutes = ({ userController, protect }) => {
  const router = express.Router();

  router.use(protect);

  router.get('/search', validate(searchUsersQuerySchema, 'query'), userController.search);
  router.put('/profile', validate(updateProfileSchema), userController.updateProfile);
  router.get('/contacts', userController.getContacts);
  router.post('/contacts', validate(addContactSchema), userController.addContact);
  router.delete('/contacts/:contactUid', userController.removeContact);

  return router;
};

module.exports = { createUserRoutes };
