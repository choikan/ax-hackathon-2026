import './_ui/ax.css';
import { MockBanner, TopNav } from './_ui/parts';

export default function WebLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="ax-page">
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
      <TopNav />
      <MockBanner />
      <div className="ax-container">{children}</div>
    </div>
  );
}
