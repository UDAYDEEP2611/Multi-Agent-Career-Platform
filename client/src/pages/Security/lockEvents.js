// When the server says a locked page's time is up (423), the gate around it
// shows the lock screen again (SecureGate.jsx)
export const LOCKED_EVENT = "uuv:pages-locked";

export const announceLocked = () => window.dispatchEvent(new Event(LOCKED_EVENT));

// For an API module of a locked page: any 423 reply locks the page again
export function watchLocked(api) {
  api.interceptors.response.use(undefined, (error) => {
    if (error.response?.status === 423) announceLocked();
    return Promise.reject(error);
  });
  return api;
}
