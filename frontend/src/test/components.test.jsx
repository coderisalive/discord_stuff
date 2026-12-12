import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ErrorBoundary from '../components/ErrorBoundary';
import ChatHeader from '../components/chat/ChatHeader';
import MessageBubble from '../components/chat/MessageBubble';

describe('Frontend core components', () => {
  it('renders ChatHeader and triggers call & search callbacks', () => {
    const onToggleSearch = vi.fn();
    const onStartVoiceCall = vi.fn();
    render(
      <ChatHeader
        chat={{ id: 'u2', name: 'Bob' }}
        isGroup={false}
        isOnline
        showSearch={false}
        onToggleSearch={onToggleSearch}
        onBack={() => {}}
        onStartVoiceCall={onStartVoiceCall}
        onStartVideoCall={() => {}}
        onOpenGroupInfo={() => {}}
        onOpenChatInfo={() => {}}
        onOpenAddMember={() => {}}
        onClearChat={() => {}}
      />,
    );

    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.getByText('online')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Search Messages'));
    fireEvent.click(screen.getByTitle('Voice Call'));
    expect(onToggleSearch).toHaveBeenCalledTimes(1);
    expect(onStartVoiceCall).toHaveBeenCalledTimes(1);
  });

  it('shows Delete for everyone only on sender messages', () => {
    const onDeleteForMe = vi.fn();
    const onDeleteForEveryone = vi.fn();
    const msg = { id: 'm1', text: 'Hello', time: '10:00 am', senderId: 'u1' };

    const { rerender } = render(
      <MessageBubble
        message={msg}
        isMine
        isGroup={false}
        isMenuOpen
        menuRef={null}
        socket={null}
        currentUid="u1"
        onToggleMenu={() => {}}
        onDeleteForMe={onDeleteForMe}
        onDeleteForEveryone={onDeleteForEveryone}
        onOpenViewOnce={() => {}}
        onJoinGame={() => {}}
      />,
    );

    expect(screen.getByText('Delete for me')).toBeInTheDocument();
    expect(screen.getByText('Delete for everyone')).toBeInTheDocument();

    rerender(
      <MessageBubble
        message={msg}
        isMine={false}
        isGroup={false}
        isMenuOpen
        menuRef={null}
        socket={null}
        currentUid="u2"
        onToggleMenu={() => {}}
        onDeleteForMe={onDeleteForMe}
        onDeleteForEveryone={onDeleteForEveryone}
        onOpenViewOnce={() => {}}
        onJoinGame={() => {}}
      />,
    );

    expect(screen.getByText('Delete for me')).toBeInTheDocument();
    expect(screen.queryByText('Delete for everyone')).not.toBeInTheDocument();
  });

  it('catches child render errors in ErrorBoundary', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Boom = () => {
      throw new Error('Render crash');
    };
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Render crash');
    spy.mockRestore();
  });
});
