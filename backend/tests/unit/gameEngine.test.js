import { describe, it, expect } from 'vitest';
import {
  createInitialGameState,
  joinGameState,
  applyTicTacToeMove,
  applyTargetNumber,
  applyGuess,
  sanitizeGameForBroadcast,
} from '../../src/domain/gameEngine';

describe('gameEngine domain logic', () => {
  it('runs a full Tic-Tac-Toe win and enforces turn/bounds rules', () => {
    const { game } = createInitialGameState('p1', 'p2', 'tictactoe');
    expect(game.status).toBe('waiting');

    expect(joinGameState(game, 'intruder')).toBeNull();
    joinGameState(game, 'p2');
    expect(game.status).toBe('playing');

    expect(applyTicTacToeMove(game, 'p2', 0).error).toBe('Not your turn');
    expect(applyTicTacToeMove(game, 'p1', 9).error).toMatch(/between 0 and 8/);

    applyTicTacToeMove(game, 'p1', 0);
    expect(applyTicTacToeMove(game, 'p2', 0).error).toBe('Already occupied');
    applyTicTacToeMove(game, 'p2', 3);
    applyTicTacToeMove(game, 'p1', 1);
    applyTicTacToeMove(game, 'p2', 4);
    const winRes = applyTicTacToeMove(game, 'p1', 2);

    expect(winRes.game.status).toBe('finished');
    expect(winRes.game.winner).toBe('p1');
  });

  it('redacts secret NumberGuess target until game finishes', () => {
    const { game } = createInitialGameState('picker', 'guesser', 'numberguess');
    expect(applyTargetNumber(game, 'guesser', 50).error).toMatch(/Only the picker/);
    expect(applyTargetNumber(game, 'picker', 101).error).toMatch(/between 1 and 100/);

    applyTargetNumber(game, 'picker', 42);
    const sanitizedActive = sanitizeGameForBroadcast(game);
    expect(sanitizedActive.targetNumber).toBeUndefined();
    expect(sanitizedActive.hasTargetNumber).toBe(true);

    expect(applyGuess(game, 'guesser', 10).result).toBe('low');
    expect(applyGuess(game, 'guesser', 80).result).toBe('high');
    const win = applyGuess(game, 'guesser', 42);
    expect(win.result).toBe('correct');
    expect(win.game.status).toBe('finished');

    const sanitizedFinished = sanitizeGameForBroadcast(game);
    expect(sanitizedFinished.targetNumber).toBe(42);
  });
});
