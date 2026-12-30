// While this is there, the browser asks nobody whether to keep a password.
chrome.privacy.services.passwordSavingEnabled.set({ value: false });
// The list for a field in a frame comes in the page around that.
chrome.runtime.onMessage.addListener((message, { tab }) => void chrome.tabs.sendMessage(tab.id, message, { frameId: 0 }));
