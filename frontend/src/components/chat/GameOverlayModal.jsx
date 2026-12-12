import React from 'react';
import TicTacToe from '../TicTacToe';
import NumberGuess from '../NumberGuess';

const GameOverlayModal = ({ gameId, gameType, socket, currentUserId, onClose }) => {
  if (!gameId) return null;

  return (
    <div className="game-overlay-modal">
      <div className="game-overlay-content">
        <div className="game-overlay-header">
          <h3>
            {gameType === 'tictactoe'
              ? 'Tic-Tac-Toe'
              : gameType === 'numberguess'
                ? 'Number Guess'
                : 'Game'}
          </h3>
          <button type="button" className="game-close-btn" onClick={onClose} title="Close game">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12 19 6.41z" />
            </svg>
          </button>
        </div>
        <div className="game-overlay-body">
          {gameType === 'tictactoe' ? (
            <TicTacToe gameId={gameId} socket={socket} currentUserId={currentUserId} />
          ) : (
            <NumberGuess gameId={gameId} socket={socket} onGameEnd={onClose} />
          )}
        </div>
      </div>
    </div>
  );
};

export default GameOverlayModal;
