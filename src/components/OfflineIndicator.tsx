import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed top-4 right-4 z-50 flex items-center gap-2 rounded-lg border border-amber-400/40 bg-[#1A160B] px-3.5 py-2 text-[13px] font-medium text-amber-200 shadow-lg"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-400" />
      <span>Offline mode — local sounds ready</span>
    </div>
  );
};
