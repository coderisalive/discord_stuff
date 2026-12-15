import React, { useState, useEffect, lazy, Suspense } from 'react';
import { ThemeProvider } from './context/ThemeContext';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CallingProvider } from './calling/CallingContext';
import CallInterface from './calling/CallInterface';
import { Toaster, toast } from 'react-hot-toast';
import ProtectedRoute from './components/ProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';
import Sidebar from './components/Sidebar';
import HomePlaceholder from './components/HomePlaceholder';
import ChatWindow from './components/ChatWindow';
import RecoveryModal from './components/RecoveryModal';

const Login = lazy(() => import('./components/Login'));
const Signup = lazy(() => import('./components/Signup'));

const ChatLayout = () => {
  const [selectedChat, setSelectedChat] = useState(null);
  const { socket, user } = useAuth();

  useEffect(() => {
    if (!socket || !user) return undefined;
    const currentUid = user.firebaseUID || user.uid;

    const handlePrivateMsg = (data) => {
      const isViewingUser =
        selectedChat &&
        !selectedChat.isGroup &&
        (selectedChat.id === data.senderUid || selectedChat.email === data.senderEmail);
      const isSenderMe = (data.senderUid || data.senderId) === currentUid;

      if (!isViewingUser && !isSenderMe) {
        toast(`New message from ${data.senderName || 'Someone'}`, {
          icon: '💬',
          style: {
            borderRadius: '10px',
            background: 'var(--bg-secondary)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border)',
          },
        });
      }
    };

    const handleGroupMsg = (data) => {
      const isViewingGroup = selectedChat && selectedChat.isGroup && selectedChat.id === data.groupId;
      const isSenderMe = (data.senderUid || data.senderId) === currentUid;

      if (!isViewingGroup && !isSenderMe) {
        toast(`${data.senderName || 'Someone'} sent a group message`, {
          icon: '👥',
          style: {
            borderRadius: '10px',
            background: 'var(--bg-secondary)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border)',
          },
        });
      }
    };

    socket.on('receive_message', handlePrivateMsg);
    socket.on('receive_group_message', handleGroupMsg);

    return () => {
      socket.off('receive_message', handlePrivateMsg);
      socket.off('receive_group_message', handleGroupMsg);
    };
  }, [socket, selectedChat, user]);

  return (
    <div className={`main-layout ${selectedChat ? 'has-selected-chat' : ''}`}>
      <Toaster
        position="top-right"
        reverseOrder={false}
        toastOptions={{
          style: {
            background: 'var(--surface)',
            color: 'var(--text-main)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--shadow-md)',
          },
        }}
      />
      <RecoveryModal />
      <Sidebar onChatSelect={setSelectedChat} selectedChatId={selectedChat?.id} />
      {selectedChat ? (
        <ChatWindow chat={selectedChat} onBack={() => setSelectedChat(null)} />
      ) : (
        <HomePlaceholder />
      )}
    </div>
  );
};

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <AuthProvider>
            <div className="app-container">
              <Suspense
                fallback={
                  <div className="loader-container">
                    <div className="loader" />
                  </div>
                }
              >
                <Routes>
                  <Route path="/login" element={<Login />} />
                  <Route path="/signup" element={<Signup />} />
                  <Route
                    path="/"
                    element={
                      <ProtectedRoute>
                        <CallingProvider>
                          <ChatLayout />
                          <CallInterface />
                        </CallingProvider>
                      </ProtectedRoute>
                    }
                  />
                  <Route path="*" element={<Navigate to="/" />} />
                </Routes>
              </Suspense>
            </div>
          </AuthProvider>
        </Router>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
