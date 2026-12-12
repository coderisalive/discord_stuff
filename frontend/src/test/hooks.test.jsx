import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { useViewOnceBurn } from '../hooks/useViewOnceBurn';
import { unwrapResponse, ApiError } from '../services/apiClient';

const BurnProbe = ({ socket, chatId, isGroup, currentUid, messages }) => {
  useViewOnceBurn({ socket, chatId, isGroup, currentUid, messages });
  return <div>probe</div>;
};

describe('useViewOnceBurn and apiClient contract', () => {
  it('does not burn view-once messages on messages state update, only on exit/hidden', () => {
    const emit = vi.fn();
    const socket = { emit };

    const msg1 = [{ id: 'm1', isViewOnce: true, isOpened: false, seen: true, senderId: 'bob' }];
    const msg2 = [
      ...msg1,
      { id: 'm2', isViewOnce: false, isOpened: false, seen: true, senderId: 'bob' },
    ];

    const { rerender, unmount } = render(
      <BurnProbe
        socket={socket}
        chatId="alice_bob"
        isGroup={false}
        currentUid="alice"
        messages={msg1}
      />,
    );

    // Updating messages array must NOT prematurely trigger mark_opened
    rerender(
      <BurnProbe
        socket={socket}
        chatId="alice_bob"
        isGroup={false}
        currentUid="alice"
        messages={msg2}
      />,
    );
    expect(emit).not.toHaveBeenCalled();

    // Leaving chat (unmount) burns seen view-once messages from other user
    unmount();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('mark_opened', {
      chatId: 'alice_bob',
      messageId: 'm1',
      isGroup: false,
    });
  });

  it('unwraps canonical API envelope and throws ApiError on failure payload', () => {
    const ok = unwrapResponse({
      status: 200,
      data: { success: true, data: [{ id: 1 }], meta: { limit: 50 } },
    });
    expect(ok).toEqual({ data: [{ id: 1 }], meta: { limit: 50 } });

    expect(() =>
      unwrapResponse({
        status: 403,
        data: { success: false, error: { code: 'FORBIDDEN', message: 'Denied' } },
      }),
    ).toThrowError(ApiError);
  });
});
