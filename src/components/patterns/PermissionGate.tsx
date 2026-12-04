import React from 'react';
import { useAuth } from '../../context/AuthContext';
import type { AppUser } from '../../types/inventory';

export interface PermissionGateProps {
  allowedRoles: Array<AppUser['role'] | 'staff'>;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * UI-only role gate. Server endpoints remain authoritative.
 */
export const PermissionGate: React.FC<PermissionGateProps> = ({
  allowedRoles,
  fallback = null,
  children,
}) => {
  const { currentUser } = useAuth();
  if (!currentUser || !allowedRoles.includes(currentUser.role as AppUser['role'] | 'staff')) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
};
