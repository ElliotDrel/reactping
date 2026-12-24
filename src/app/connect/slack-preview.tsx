/**
 * A simplified picture of Slack's approval screen, checked against the live one on December 24, 2026, so people
 * recognize it and know which button to select. Nothing in it is a control. If Slack changes its screen, or approves
 * ReactPing for its Marketplace, update this to match.
 */
const ICONS = {
  person: "M8 8.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2.5 13.5c0-2 1.5-3 3-3h5c1.5 0 3 1 3 3Z",
  chat: "M3 13.5l.6-2.2A5.7 5.7 0 1 1 5.5 13Z",
  flag: "M3.5 14V2.5h9l-2 3 2 3h-9",
  grid: "M2.5 2.5h4v4h-4ZM9.5 2.5h4v4h-4ZM2.5 9.5h4v4h-4ZM9.5 9.5h4v4h-4Z",
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor">
      <path d={ICONS[name]} />
    </svg>
  );
}

function Permission({ icon, children }: { icon: keyof typeof ICONS; children: string }) {
  return (
    <span className="slack-permission">
      <Icon name={icon} />
      {children}
    </span>
  );
}

export function SlackPreview() {
  return (
    <figure className="slack-preview">
      <figcaption>Preview of Slack's approval screen</figcaption>
      {/* data-nosnippet keeps Slack's wording out of search results for this page. */}
      <div
        className="slack-screen"
        role="img"
        aria-label="Slack's approval screen. Choose your workspace, then select Allow at the bottom."
        data-nosnippet=""
      >
        <div className="slack-bar">
          <svg viewBox="0 0 122.8 122.8" width="16" height="16">
            <path
              fill="#e01e5a"
              d="M25.8 77.6a12.9 12.9 0 1 1-12.9-12.9h12.9Zm6.5 0a12.9 12.9 0 0 1 25.8 0v32.3a12.9 12.9 0 0 1-25.8 0Z"
            />
            <path
              fill="#36c5f0"
              d="M45.2 25.8a12.9 12.9 0 1 1 12.9-12.9v12.9Zm0 6.5a12.9 12.9 0 0 1 0 25.8H12.9a12.9 12.9 0 0 1 0-25.8Z"
            />
            <path
              fill="#2eb67d"
              d="M97 45.2a12.9 12.9 0 1 1 12.9 12.9H97Zm-6.5 0a12.9 12.9 0 0 1-25.8 0V12.9a12.9 12.9 0 0 1 25.8 0Z"
            />
            <path
              fill="#ecb22e"
              d="M77.6 97a12.9 12.9 0 1 1-12.9 12.9V97Zm0-6.5a12.9 12.9 0 0 1 0-25.8h32.3a12.9 12.9 0 0 1 0 25.8Z"
            />
          </svg>
          slack
        </div>
        <div className="slack-body">
          <div>
            <svg className="slack-app-icon" viewBox="-6 -6 44 44" width="36" height="36">
              <path d="M6 5h20a4 4 0 0 1 4 4v11a4 4 0 0 1-4 4H14l-6.5 5v-5H6a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4z" />
              <circle cx="23" cy="9.5" r="5" />
            </svg>
            <p className="slack-title">Allow ReactPing to access Slack</p>
            <p className="slack-flag">
              <Icon name="flag" />
              App not approved by Slack
            </p>
            <p className="slack-label">Where do you want to use ReactPing?</p>
            <p className="slack-picker">Your workspace</p>
          </div>
          <div>
            <div className="slack-permissions">
              <p className="slack-label">Information ReactPing can view</p>
              <Permission icon="person">Content and info about you</Permission>
              <Permission icon="chat">Content and info about channels & conversations</Permission>
              <Permission icon="grid">Content and info about your workspace</Permission>
              <p className="slack-label">Actions ReactPing can take</p>
              <Permission icon="chat">Perform actions in channels & conversations</Permission>
              <Permission icon="grid">Perform actions in your workspace</Permission>
            </div>
            <div className="slack-buttons">
              <span className="slack-cancel">Cancel</span>
              <span className="slack-allow">
                Allow
                <svg className="slack-circle" viewBox="0 0 120 72" width="108" height="65" fill="none">
                  <path pathLength="1" d="M84 9C50 1 10 10 7 35c-3 24 32 31 60 29 29-2 48-14 46-33C111 12 76 5 40 11" />
                  <path pathLength="1" d="M84 9C50 1 10 10 7 35c-3 24 32 31 60 29 29-2 48-14 46-33C111 12 76 5 40 11" />
                </svg>
              </span>
            </div>
          </div>
        </div>
        <span className="slack-callout">Select Allow in Slack</span>
      </div>
    </figure>
  );
}
