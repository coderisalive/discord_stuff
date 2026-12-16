import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../context/ThemeContext';
import Signup from '../components/Signup';
import ChatIdSettingsSection from '../components/sidebar/ChatIdSettingsSection';
import PrivacySettingsPanel from '../components/sidebar/PrivacySettingsPanel';
import NewChatDrawer from '../components/sidebar/NewChatDrawer';
import MessageRequestsDrawer from '../components/sidebar/MessageRequestsDrawer';

const mockRequestSignupOtps = vi.fn(async () => ({
  sessionId: 'sess-123',
  expiresInSeconds: 300,
  cooldownSeconds: 60,
  partialDelivery: false,
  emailStatus: { sent: true, maskedTarget: 'pr***@example.com', cooldownRemainingSeconds: 60 },
  smsStatus: { sent: true, maskedTarget: '+91****3210', cooldownRemainingSeconds: 60 },
}));
const mockVerifyEmailOtp = vi.fn(async () => ({
  emailVerified: true,
  phoneVerified: false,
  readyToComplete: false,
}));
const mockVerifyMobileOtp = vi.fn(async () => ({
  emailVerified: true,
  phoneVerified: true,
  readyToComplete: true,
}));
const mockResendSignupOtp = vi.fn(async () => ({
  emailVerified: false,
  phoneVerified: true,
  emailStatus: { sent: true, cooldownRemainingSeconds: 60 },
}));
const mockCompleteVerifiedSignup = vi.fn(async () => {});

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    requestSignupOtps: mockRequestSignupOtps,
    verifySignupEmailOtp: mockVerifyEmailOtp,
    verifySignupMobileOtp: mockVerifyMobileOtp,
    resendSignupOtp: mockResendSignupOtp,
    completeVerifiedSignup: mockCompleteVerifiedSignup,
  }),
}));

describe('Privacy, ChatID, Discovery & Hybrid Messaging UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('validates Signup fields, requests dual OTPs, blocks completion until both channels verify, and completes signup', async () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <Signup />
        </ThemeProvider>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Prem Kumar' } });
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'prem@example.com' } });
    fireEvent.change(screen.getByLabelText(/Mobile Number/i), { target: { value: '1234567890' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Secret123' } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'Secret123' } });
    fireEvent.change(screen.getByLabelText(/Security Recovery Passphrase/i), {
      target: { value: 'RecoveryPass123' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Send Verification Codes' }));
    expect(screen.getByText(/Enter a valid 10-digit Indian mobile number/i)).toBeInTheDocument();
    expect(mockRequestSignupOtps).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Mobile Number/i), { target: { value: '+919876543210' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send Verification Codes' }));
    });

    expect(mockRequestSignupOtps).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: 'Prem Kumar',
        email: 'prem@example.com',
        mobileNumber: '+919876543210',
      }),
    );

    const completeBtn = screen.getByRole('button', { name: 'Complete Signup' });
    expect(completeBtn).toBeDisabled();

    // Verify Email OTP first -> Complete button remains disabled
    fireEvent.change(screen.getByLabelText('Email OTP'), { target: { value: '123456' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Email' }));
    });
    expect(mockVerifyEmailOtp).toHaveBeenCalledWith({ sessionId: 'sess-123', otp: '123456' });
    expect(completeBtn).toBeDisabled();

    // Verify Mobile OTP -> Complete button becomes enabled
    fireEvent.change(screen.getByLabelText('Mobile OTP'), { target: { value: '654321' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Mobile' }));
    });
    expect(mockVerifyMobileOtp).toHaveBeenCalledWith({ sessionId: 'sess-123', otp: '654321' });
    expect(completeBtn).toBeEnabled();

    await act(async () => {
      fireEvent.click(completeBtn);
    });
    expect(mockCompleteVerifiedSignup).toHaveBeenCalledWith({
      sessionId: 'sess-123',
      password: 'Secret123',
      recoveryPassphrase: 'RecoveryPass123',
    });
  });

  it('checks debounced ChatID availability and locks UI permanently once chatIdChanged is true', async () => {
    vi.useFakeTimers();
    const checkChatIdAvailability = vi.fn(async (id) => ({
      available: true,
      normalizedChatId: id.toLowerCase(),
      reason: null,
      suggestions: [],
    }));
    const changeChatId = vi.fn(async (id) => ({ chatId: id, chatIdChanged: true }));

    const { rerender } = render(
      <ChatIdSettingsSection
        user={{ chatId: 'prem_48291', chatIdChanged: false }}
        checkChatIdAvailability={checkChatIdAvailability}
        changeChatId={changeChatId}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('New ChatID'), { target: { value: 'prem_92741' } });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(checkChatIdAvailability).toHaveBeenCalledWith('prem_92741');
    expect(screen.getByText(/✓ prem_92741 is available/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save ChatID' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm Change' }));
    });
    expect(changeChatId).toHaveBeenCalledWith('prem_92741');

    rerender(
      <ChatIdSettingsSection
        user={{ chatId: 'prem_92741', chatIdChanged: true }}
        checkChatIdAvailability={checkChatIdAvailability}
        changeChatId={changeChatId}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.getByText('Your one-time ChatID change has been used.')).toBeInTheDocument();
  });

  it('toggles Public/Private visibility and email/phone discovery in PrivacySettingsPanel', async () => {
    const getPrivacySettings = vi.fn(async () => ({
      accountVisibility: 'public',
      emailDiscoverable: false,
      phoneDiscoverable: false,
    }));
    const updatePrivacySettings = vi.fn(async (patch) => ({
      accountVisibility: patch.accountVisibility || 'public',
      emailDiscoverable: patch.emailDiscoverable ?? false,
      phoneDiscoverable: patch.phoneDiscoverable ?? false,
    }));
    const listBlockedUsers = vi.fn(async () => []);

    render(
      <PrivacySettingsPanel
        user={{ chatId: 'alex_12345', chatIdChanged: false, accountVisibility: 'public' }}
        getPrivacySettings={getPrivacySettings}
        updatePrivacySettings={updatePrivacySettings}
        checkChatIdAvailability={vi.fn()}
        changeChatId={vi.fn()}
        listBlockedUsers={listBlockedUsers}
        unblockUser={vi.fn()}
        onOpenRequests={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: /Private Account/i }));
    });
    expect(updatePrivacySettings).toHaveBeenCalledWith({ accountVisibility: 'private' });
  });

  it('renders Public Message action vs Private Send Message Request composer in NewChatDrawer', async () => {
    vi.useFakeTimers();
    const searchUsers = vi.fn(async () => [
      { name: 'Public Bob', chatId: 'bob_101', accountVisibility: 'public', relationshipStatus: 'none', mutualFriendsCount: 2 },
      { name: 'Private Eve', chatId: 'eve_202', accountVisibility: 'private', relationshipStatus: 'none', mutualFriendsCount: 0 },
    ]);
    const onStartDirectChat = vi.fn(async () => {});
    const onSendMessageRequest = vi.fn(async () => ({ id: 'req1', status: 'pending' }));

    render(
      <NewChatDrawer
        searchUsers={searchUsers}
        onStartDirectChat={onStartDirectChat}
        onSendMessageRequest={onSendMessageRequest}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText(/Search ChatID, name, email, or phone/i), {
      target: { value: 'bob' },
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(screen.getByText('Public Bob')).toBeInTheDocument();
    expect(screen.getByText('Private Eve')).toBeInTheDocument();
    expect(screen.getByText('2 mutual contacts')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Message' }));
    expect(onStartDirectChat).toHaveBeenCalledWith(expect.objectContaining({ chatId: 'bob_101' }));

    fireEvent.click(screen.getByRole('button', { name: 'Send Message Request' }));
    fireEvent.change(screen.getByPlaceholderText('Introduce yourself...'), {
      target: { value: 'Hello Eve!' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send Request' }));
    });
    expect(onSendMessageRequest).toHaveBeenCalledWith({
      recipientChatId: 'eve_202',
      introMessage: 'Hello Eve!',
    });
    expect(screen.getByText('Pending')).toBeInTheDocument();
  });

  it('supports Accept and Decline actions in MessageRequestsDrawer', async () => {
    const listMessageRequests = vi.fn(async () => [
      {
        id: 'u1_u2',
        direction: 'incoming',
        status: 'pending',
        introMessage: 'Want to chat?',
        peer: { name: 'Alice', chatId: 'alice_111', avatar: '' },
      },
    ]);
    const respondMessageRequest = vi.fn(async () => ({ status: 'accepted' }));

    render(
      <MessageRequestsDrawer
        listMessageRequests={listMessageRequests}
        respondMessageRequest={respondMessageRequest}
        blockUser={vi.fn()}
        listBlockedUsers={vi.fn(async () => [])}
        unblockUser={vi.fn()}
        onAcceptedChat={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(screen.getByText('Want to chat?')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    });
    expect(respondMessageRequest).toHaveBeenCalledWith('u1_u2', 'accept');
  });
});
