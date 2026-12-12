import React, { useState, useEffect } from 'react';
import { giphyApi } from '../services/api';
import { env } from '../config/env';

const StickerPicker = ({ onSelectGif, onClose }) => {
  const [gifs, setGifs] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const trimmed = search.trim();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const items = await giphyApi.fetchGifs(trimmed || 'trending');
        if (active) setGifs(items);
      } catch {
        if (active) setGifs([]);
      } finally {
        if (active) setLoading(false);
      }
    }, trimmed ? 400 : 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search]);

  return (
    <div className="sticker-picker-popover glass-panel">
      <div className="picker-tabs">
        <button type="button" className="active" style={{ cursor: 'default' }}>
          GIFs
        </button>
      </div>

      <div className="picker-content">
        <div className="gif-picker-container">
          <div className="gif-search">
            <input
              type="text"
              placeholder="Search GIPHY..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoFocus
            />
          </div>
          {!env.giphyApiKey ? (
            <div className="loader" style={{ textAlign: 'center', padding: '20px', color: 'var(--text-secondary)' }}>
              GIPHY API key not configured (VITE_GIPHY_API_KEY).
            </div>
          ) : loading ? (
            <div className="loader" style={{ textAlign: 'center', padding: '20px', color: 'var(--text-secondary)' }}>
              Searching...
            </div>
          ) : (
            <div className="gif-grid">
              {gifs.map((gif) => (
                <div
                  key={gif.id}
                  className="gif-item"
                  onClick={() => {
                    onSelectGif(gif.images.fixed_height.url);
                    onClose();
                  }}
                >
                  <img src={gif.images.fixed_height_small.url} alt={gif.title} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default StickerPicker;
