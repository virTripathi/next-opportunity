import React from 'react';
import { PreferencesExplorer } from './PreferencesExplorer';

// Clean alias re-export for backward compatibility
export const ProfileView: React.FC<any> = (props) => {
  return (
    <PreferencesExplorer
      savedJobIds={[]}
      onToggleSaveJob={() => {}}
      onOpenJobDetail={() => {}}
      {...props}
    />
  );
};

export default ProfileView;
