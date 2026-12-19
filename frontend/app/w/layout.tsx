import './_ui/ax.css';
import { MockBanner, TopNav } from './_ui/parts';

export default function WebLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="ax-page">
      <TopNav />
      <main className="ax-container" id="content">
        <MockBanner />
        {children}
      </main>
    </div>
  );
}
