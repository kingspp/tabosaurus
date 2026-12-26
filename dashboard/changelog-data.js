// changelog-data.js — content for the in-app changelog (Settings → right panel).
//
// Kept separate from dashboard.js so this can be regenerated/updated (e.g. by
// CI/CD on release) without touching application code. Loaded as a classic
// <script> before dashboard.js (same no-build-step pattern as
// spotlight/rank.js), assigning globalThis.TABOSAURUS_CHANGELOG.

(function (root) {
  root.TABOSAURUS_CHANGELOG = [
    {
      version: '0.4.5',
      date: 'Dec 2026',
      tag: 'Latest',
      items: [
        'The Shortcuts list in Settings labels the toolbar icon command as "Open Tabosaurus (toolbar icon)". Shortcuts that are not set now read "Not set".',
      ],
    },
    {
      version: '0.4.4',
      date: 'Dec 2026',
      items: [
        'Tabosaurus is 100% local, so it can\'t see who uses it. After it has helped you for a week, the dashboard asks once whether you\'d star it on GitHub. Pick Maybe later or Don\'t ask again and it stays out of your way.',
        'Turn the ask off anytime with Ask for a GitHub star in Settings → Appearance. Nothing is ever sent anywhere.',
      ],
    },
    {
      version: '0.4.3',
      date: 'Dec 2026',
      items: [
        'Spotlight now runs in its own sealed frame on web pages, so websites can\'t see what you type into it.',
        'Fonts are now built in. Tabosaurus no longer contacts Google Fonts.',
        'Websites can no longer load the Tabosaurus dashboard.',
        'Tabs with javascript:, data:, blob:, or filesystem: addresses are no longer opened or restored.',
        'Backups are checked more strictly on import, using the same limits as the Settings screen.',
      ],
    },
    {
      version: '0.4.2',
      date: 'Dec 2026',
      items: [
        'Startup is much faster when you have thousands of tabs.',
        'Tabosaurus now forgets old one-off pages it was tracking, so saved data stays small and saving stays fast. Pages you\'ve opened often are never forgotten.',
        'If saving ever fails because storage is full, Tabosaurus frees space and tries again instead of silently stopping.',
        'Fewer background saves while pages load, so the sidebar and dashboard redraw less often.',
      ],
    },
    {
      version: '0.4.1',
      date: 'Dec 2026',
      items: [
        'New in Settings: a "Hide from Spotlight" tab under URL rules. Tabs that match a rule no longer appear in Spotlight, including search, recents, pinned, and notifications, but they stay in their projects.',
      ],
    },
    {
      version: '0.4.0',
      date: 'Dec 2026',
      items: [
        'New in Spotlight: "/stat, Open statistics" opens the dashboard on the Statistics view.',
        'The dashboard now shows site icons from Chrome\'s local cache, so it no longer contacts websites or logs errors for sites that are offline.',
        'Fixed the Spotlight /merge closing animation. The remaining tabs now slide into the gaps left by the closed ones.',
      ],
    },
    {
      version: '0.3.20',
      date: 'Dec 2026',
      items: [
        'New in the sidebar: "Report a bug / feedback" opens a pre-filled GitHub issue. The form includes only the extension version and your browser, never your tabs or settings. "Star on GitHub" opens the project page.',
      ],
    },
    {
      version: '0.3.19',
      date: 'Dec 2026',
      items: [
        'Fixed the Spotlight /merge view. Your "Close on merge" patterns now show their real text and the correct number of matching tabs, instead of "[object Object]". The color grid highlights exactly the tabs that Merge duplicates will close, and lists them first.',
        'Fixed an "Extension context invalidated" error that appeared after reloading the extension.',
        'The "Close on merge" and "Sensitive sites" rule lists now support Domain, Starts with, Contains, and Regex rules, and each rule shows how many open tabs it matches.',
      ],
    },
    {
      version: '0.3.18',
      date: 'Dec 2026',
      items: [
        'New Spotlight command, "Order tabs". It shows your open tabs as a color grid and sorts each window\'s tabs by site color, then by hostname. Pinned tabs stay first, and tabs never move to another window. Press Enter or "Run /order" to sort.',
        'Spotlight search and command icons now use the accent color, and the sensitive-site command has a new icon.',
      ],
    },
    {
      version: '0.3.17',
      date: 'Dec 2026',
      items: [
        'Merge duplicates in Spotlight now opens a /merge view. It shows your open tabs, lists your "Close on merge" patterns with how many tabs each one matches, and runs the merge from there. Type a pattern and press Enter to save it; press Enter on an empty line to run the merge.',
      ],
    },
    {
      version: '0.3.16',
      date: 'Dec 2026',
      items: [
        'Fixed Spotlight arrow keys not working when a page modal, like a Jira ticket, is open. Keys now navigate Spotlight instead of the page behind it.',
      ],
    },
    {
      version: '0.3.15',
      date: 'Dec 2026',
      items: [
        'Mark a Project or a website as sensitive. Its tabs get a red icon so you can spot them at a glance.',
        'New "Sensitive window" setting (Privacy and sharing) keeps sensitive tabs in their own window. Normal pages you open there move back to your other window.',
        'Share mode hides the sensitive window and its tabs while you present. Start it from Spotlight or set a shortcut in Chrome\'s extension shortcuts.',
        'Merge windows leaves sensitive tabs in their own window.',
      ],
    },
    {
      version: '0.3.14',
      date: 'Dec 2026',
      items: [
        'Fixed "Load time saved" on the Stats page showing "~null" for tabs that loaded slower on restore; those tabs are now left out of the list',
      ],
    },
    {
      version: '0.3.13',
      date: 'Dec 2026',
      items: [
        '"Close on merge" patterns now also close blank New Tab pages (add ^chrome://newtab) and other chrome:// pages, except the tab you\'re looking at',
      ],
    },
    {
      version: '0.3.12',
      date: 'Dec 2026',
      items: [
        'Fixed Chrome slowing down with many tabs open: the on-page project indicator no longer makes every tab do work each time Tabosaurus saves',
        'New "Close on merge (URL patterns)" setting: Merge duplicates also closes tabs whose URL matches any of your patterns',
      ],
    },
    {
      version: '0.3.11',
      date: 'Oct 2026',
      items: [
        'Spotlight: current tab no longer appears in the empty-query recent tabs list, preventing redundant context switching (remains searchable when querying)',
      ],
    },
    {
      version: '0.3.10',
      date: 'Oct 2026',
      items: [
        'Optional "Numbered tab shortcuts" in Spotlight: press 1-5 to jump to a result directly (Settings → Tabs & routing)',
        'Fixed lazy restore incorrectly counting idle time before activation as load time',
      ],
    },
    {
      version: '0.3.9',
      date: 'Oct 2026',
      items: [
        'Settings now include a Keyboard shortcuts card listing all extension commands and their keybindings',
        'Fixed saved history keeping permanent duplicates when two tabs on the same URL are closed',
        'Fixed "Merge Duplicates" not detecting similar URLs that differ only by anchor or trailing slash',
        'Spotlight search on Mac now uses Command+Shift+K for better Mac convention alignment',
      ],
    },
    {
      version: '0.3.8',
      date: 'Oct 2026',
      items: [
        'Fixed arrow-key navigation in Spotlight jumping to the wrong spot after scrolling the results list with the mouse wheel or trackpad',
      ],
    },
    {
      version: '0.3.7',
      date: 'Oct 2026',
      items: [
        'Fixed Spotlight sometimes showing two highlighted rows (or none) when the mouse and arrow keys disagreed on the selected item',
      ],
    },
    {
      version: '0.3.6',
      date: 'Oct 2026',
      items: [
        'Fixed "Load time saved" on the Stats page never filling in — newly opened tabs now correctly start their load timer',
      ],
    },
    {
      version: '0.3.5',
      date: 'Oct 2026',
      items: [
        "Links you open from a tab now join that tab's project automatically (Settings → \"Links follow their project\")",
        "Park a project: close just its tabs, keep them saved, and restore them later from the project menu",
        'Spotlight matches each search word separately — "kafka jira" finds Jira tabs in your Kafka project',
        "Spotlight ranks tabs from the project you're in first, without hiding other matches (Settings → \"Prioritize current project\")",
      ],
    },
    {
      version: '0.3.4',
      date: 'Oct 2026',
      items: [
        'Spotlight: type "/" to narrow results to commands only, filtered as you type, with the closest match auto-selected for arrow+Enter use',
      ],
    },
    {
      version: '0.3.3',
      date: 'Oct 2026',
      items: [
        "Reopening a tab you'd already saved into a project now reattaches to that saved entry instead of creating a duplicate",
        'Google Calendar day/week/month views now collapse to one entry per view instead of a new one each visit',
      ],
    },
    {
      version: '0.3.2',
      date: 'Oct 2026',
      items: [
        'Group tabs by open frequency — new "Opens" grouping option, plus an open-count (×N) shown on every tab row',
        'Click the version badge in the top bar to open the changelog',
      ],
    },
    {
      version: '0.3.1',
      date: 'Oct 2026',
      items: [
        'Fix: restoring a project with a saved window layout could spike memory by loading every tab in the window at once, ignoring the Lazy Restore setting. Background tabs are now discarded right after creation so Chrome reloads them lazily on focus.',
      ],
    },
    {
      version: '0.3.0',
      date: 'Jun 2026',
      items: [
        'Merge windows — select tabs across windows and combine those windows into one',
        'Backup & Restore — export all data as JSON and import it back (replace or merge)',
        'Renamed internally from YATM to Tabosaurus',
      ],
    },
    {
      version: '0.2.0',
      date: 'Jun 2026',
      items: [
        'Dashboard redesign — extension icon now opens the full dashboard directly',
        'Group By tabs by None, Name, Kind, Domain, or Date',
        'Drag and drop tabs onto projects in the sidebar',
        'Kind tags: automatic classification (PR, Notebook, Console, Chat, Mail, Doc…)',
        'Project management in sidebar — create, rename, recolor, and delete projects',
        'Actual favicons shown on all tab rows (with letter-avatar fallback)',
        'History deletion from Spotlight — × button and Ctrl+⌫ on history rows',
        'Consistent Spotlight UI on restricted pages (no more popup with traffic lights)',
        'Tabosaurus brand & green accent — new icon, logo, and color system',
        'Double-click to open tab in dashboard; single click selects',
      ],
    },
    {
      version: '0.1.0',
      date: 'Jun 2026',
      tag: 'Initial release',
      items: [
        'Core tab tracking — all open tabs synced to local storage automatically',
        'Projects — organize tabs into named, color-coded buckets',
        'Spotlight search overlay — fuzzy search across tabs, Chrome history, and commands',
        'Google fallback — search the web directly from Spotlight when nothing matches',
        'Close tabs from Spotlight — × button and Ctrl+⌫ keyboard shortcut',
        'Merge duplicate tabs — dedup by URL, keeping the most recently active copy',
        'Bulk actions in dashboard — select, move, close, or remove multiple tabs at once',
        'Window layouts — remember which tabs were in which window for project restore',
        'Settings panel — theme, routing mode, restore behavior, and more',
        'Close everything safely — snapshot all windows and close with one action',
      ],
    },
  ];
})(globalThis);
