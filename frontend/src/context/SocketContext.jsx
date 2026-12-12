import React, { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { auth } from '../config/firebaseConfig';
import { env } from '../config/env';

const SocketContext = createContext(null);

export const useSocket = () => useContext(SocketContext);

/**
 * Manages the authenticated Socket.IO connection, online presence map,
 * and automatic token refresh on reconnect.
 */
export const SocketProvider = ({ user, children }) => {
  const [socket, setSocket] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState(() => new Set());

  useEffect(() => {
    const uid = user?.firebaseUID || user?.uid;
    if (!user || !uid || !auth.currentUser) {
      return undefined;
    }

    let active = true;
    let instance = null;

    const connectSocket = async () => {
      try {
        const token = await auth.currentUser.getIdToken();
        if (!active) return;

        instance = io(env.socketUrl, {
          auth: { token },
          reconnection: true,
          reconnectionAttempts: Infinity,
          reconnectionDelay: 1000,
          reconnectionDelayMax: 10000,
        });

        instance.on('connect', () => {
          setIsConnected(true);
          instance.emit('join', {}, (ack) => {
            if (ack?.ok && Array.isArray(ack.onlineUsers)) {
              setOnlineUsers(new Set(ack.onlineUsers));
            }
          });
        });

        instance.on('disconnect', () => {
          setIsConnected(false);
        });

        instance.on('presence_update', ({ uid: changedUid, online }) => {
          if (!changedUid) return;
          setOnlineUsers((prev) => {
            const next = new Set(prev);
            if (online) next.add(changedUid);
            else next.delete(changedUid);
            return next;
          });
        });

        instance.io.on('reconnect_attempt', async () => {
          try {
            if (auth.currentUser) {
              const freshToken = await auth.currentUser.getIdToken();
              instance.auth = { token: freshToken };
            }
          } catch {
            // Reconnect will retry with existing auth state
          }
        });

        setSocket(instance);
      } catch {
        setIsConnected(false);
      }
    };

    connectSocket();

    return () => {
      active = false;
      if (instance) {
        instance.removeAllListeners();
        instance.close();
      }
      setSocket(null);
      setIsConnected(false);
      setOnlineUsers(new Set());
    };
  }, [user]);

  return (
    <SocketContext.Provider value={{ socket, isConnected, onlineUsers }}>
      {children}
    </SocketContext.Provider>
  );
};
