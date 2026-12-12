const parseIceServers = (raw) => {
  const defaultIceServers = [
    {
      urls: [
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
        'stun:stun.l.google.com:19302',
      ],
    },
  ];
  if (!raw) return defaultIceServers;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : defaultIceServers;
  } catch {
    return defaultIceServers;
  }
};

export const env = {
  apiUrl: import.meta.env.VITE_API_URL || 'http://localhost:5001/api/v1',
  socketUrl: import.meta.env.VITE_SOCKET_URL || 'http://localhost:5001',
  giphyApiKey: import.meta.env.VITE_GIPHY_API_KEY || '',
  firebase: {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
    measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
    databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
  },
  iceServers: parseIceServers(import.meta.env.VITE_ICE_SERVERS),
};
