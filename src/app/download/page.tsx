const releaseDownload = "https://github.com/Nick-av/Averidi-dashboard/releases/latest/download";
const latestRelease = "https://github.com/Nick-av/Averidi-dashboard/releases/latest";
const hostedDashboard = "https://www.averidi.com/dashboard/app/";

export const metadata = {
  title: "Install and download Averidi Dashboard",
  description: "Open Averidi Dashboard online, install it as a browser app, or download the Windows and macOS desktop application.",
  robots: { index: true, follow: true }
};

const installers = [
  {
    name: "Windows 64-bit",
    detail: "Windows installer (.exe) · x64",
    href: `${releaseDownload}/Averidi-Dashboard-Windows-x64.exe`
  },
  {
    name: "macOS — Apple silicon",
    detail: "Disk image (.dmg) · Apple M-series",
    href: `${releaseDownload}/Averidi-Dashboard-macOS-arm64.dmg`
  },
  {
    name: "macOS — Intel",
    detail: "Disk image (.dmg) · Intel 64-bit",
    href: `${releaseDownload}/Averidi-Dashboard-macOS-x64.dmg`
  }
];

export default function DownloadPage() {
  return (
    <main className="av-page">
      <header className="av-page-header">
        <div>
          <h1>Install Averidi Dashboard</h1>
          <p>Choose how you want to access your Dashboard.</p>
        </div>
        <a className="av-button-secondary" href={hostedDashboard}>Open hosted Dashboard</a>
      </header>

      <section className="av-card" aria-labelledby="hosted-title" style={{ marginBottom: 18 }}>
        <h2 id="hosted-title">Use Averidi Dashboard in your browser</h2>
        <p>The hosted application runs online. Sign in or create an account to access your workspace.</p>
        <a className="av-button-primary" href={hostedDashboard}>Open Averidi Dashboard</a>
      </section>

      <section className="av-card" aria-labelledby="pwa-title" style={{ marginBottom: 18 }}>
        <h2 id="pwa-title">Install the browser app (PWA)</h2>
        <p>There is no separate PWA installer. Open the hosted Dashboard in a supported browser and use its Install option or the installation instructions shown in the app. The installed app gets its own desktop or home-screen icon and opens in an app-style window.</p>
        <p className="av-muted">The PWA remains connected to the hosted service. Workspace data and Dashboard operations require an internet connection.</p>
        <a className="av-button-primary" href={hostedDashboard}>Open Dashboard to install</a>
      </section>

      <section className="av-card" aria-labelledby="desktop-title">
        <h2 id="desktop-title">Download the offline desktop application</h2>
        <p>Install the Windows or macOS application on your computer. The desktop edition stores and processes its workspace data locally and is designed to continue working offline.</p>
        <div className="av-card-grid">
          {installers.map((installer) => (
            <article key={installer.name} className="av-card">
              <h3>{installer.name}</h3>
              <p className="av-muted">{installer.detail}</p>
              <a className="av-button-primary" href={installer.href}>Download installer</a>
            </article>
          ))}
        </div>
        <p className="av-muted" style={{ marginTop: 18 }}>Desktop installers are published after the signed release workflow completes. If a download is not available yet, check the latest release below.</p>
        <p><a href={`${releaseDownload}/SHA256SUMS.txt`}>Verify installer SHA-256 checksums</a> · <a href={latestRelease} target="_blank" rel="noopener noreferrer">Release notes and all downloads</a></p>
      </section>
    </main>
  );
}
