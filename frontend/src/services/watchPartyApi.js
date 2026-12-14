import { apiClient, unwrapResponse, normalizeAxiosError } from './apiClient';
import { env } from '../config/env';

const request = async (promise) => {
  try {
    const res = await promise;
    return unwrapResponse(res).data;
  } catch (err) {
    throw normalizeAxiosError(err);
  }
};

export const watchPartyApi = {
  createRoom: (payload = {}) => request(apiClient.post('/watch-party/rooms', payload)),
  joinRoom: (payload) => request(apiClient.post('/watch-party/rooms/join', payload)),
  getRoom: (roomId) => request(apiClient.get(`/watch-party/rooms/${roomId}`)),
  leaveRoom: (roomId) => request(apiClient.post(`/watch-party/rooms/${roomId}/leave`)),
  closeRoom: (roomId) => request(apiClient.delete(`/watch-party/rooms/${roomId}`)),
  issueDownloadToken: (roomId) =>
    request(apiClient.post(`/watch-party/rooms/${roomId}/download-token`)),

  initUpload: (payload) => request(apiClient.post('/watch-party/uploads/init', payload)),
  getUploadStatus: (uploadId) =>
    request(apiClient.get(`/watch-party/uploads/${uploadId}/status`)),
  uploadChunk: (uploadId, chunkIndex, blob, signal) =>
    request(
      apiClient.put(`/watch-party/uploads/${uploadId}/chunks/${chunkIndex}`, blob, {
        headers: { 'Content-Type': 'application/octet-stream' },
        signal,
        timeout: 60000,
      }),
    ),
  completeUpload: (uploadId) =>
    request(apiClient.post(`/watch-party/uploads/${uploadId}/complete`, {}, { timeout: 120000 })),
  cancelUpload: (uploadId) => request(apiClient.delete(`/watch-party/uploads/${uploadId}`)),

  getAbsoluteStreamUrl: (streamPath) => `${env.apiUrl}${streamPath}`,
};
