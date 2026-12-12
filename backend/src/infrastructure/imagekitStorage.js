const ImageKit = require('imagekit');
const { env } = require('../config/env');

const createImagekitStorage = () => {
  const configured = Boolean(
    env.IMAGEKIT_PUBLIC_KEY && env.IMAGEKIT_PRIVATE_KEY && env.IMAGEKIT_URL_ENDPOINT,
  );

  const client = configured
    ? new ImageKit({
        publicKey: env.IMAGEKIT_PUBLIC_KEY,
        privateKey: env.IMAGEKIT_PRIVATE_KEY,
        urlEndpoint: env.IMAGEKIT_URL_ENDPOINT,
      })
    : null;

  return {
    isConfigured: () => configured,
    uploadFile: async ({ buffer, fileName, folder = '/chat_uploads/' }) => {
      if (!client) {
        throw new Error('Media storage (ImageKit) is not configured');
      }
      return client.upload({
        file: buffer,
        fileName,
        folder,
      });
    },
    deleteFile: async (fileId) => {
      if (!client) {
        throw new Error('Media storage (ImageKit) is not configured');
      }
      return client.deleteFile(fileId);
    },
  };
};

module.exports = { createImagekitStorage };
