const MENU_ID = 'btm-verify';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: 'Verify with BreakTheMachine',
    contexts: ['selection'],
  });
});

// Clicking the toolbar icon opens the side panel too.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab?.windowId) return;
  // Chrome requires this call to happen directly in response to the user's click.
  await chrome.sidePanel.open({ windowId: tab.windowId });
  // Keep only what the user selected. Nothing else from the page is read.
  await chrome.storage.session.set({
    capture: { text: info.selectionText ?? '', capturedAt: Date.now() },
  });
});
