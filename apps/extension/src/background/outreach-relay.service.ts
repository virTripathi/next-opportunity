import type {
  BindOutreachTargetRequest,
  ExtractedProfileData,
  OutreachTargetRecord,
  ResolveProfileResponse,
  UpdateOutreachTargetRequest,
} from '@next-opportunity/shared-types';
import { authorizedExtensionFetch, hasStoredAuthToken } from './auth-session.service';
import { getTabState, setTabState } from './tab-state.store';

export async function handleResolveProfile(
  tabId: number,
  profile: ExtractedProfileData,
): Promise<ResolveProfileResponse | null> {
  if (!(await hasStoredAuthToken())) {
    await setTabState(tabId, {
      outreachResolve: null,
      outreachError: null,
    });
    return null;
  }

  try {
    const resolved = await authorizedExtensionFetch<ResolveProfileResponse>(
      '/outreach/resolve',
      {
        method: 'POST',
        body: JSON.stringify({
          profileUrl: profile.profileUrl,
          platform: profile.platform,
          ...(profile.fullName ? { fullName: profile.fullName } : {}),
          ...(profile.headline ? { headline: profile.headline } : {}),
          ...(profile.company ? { company: profile.company } : {}),
          ...(profile.connectionDegree ? { connectionDegree: profile.connectionDegree } : {}),
          ...(profile.hasConnectButton !== undefined
            ? { hasConnectButton: profile.hasConnectButton }
            : {}),
          ...(profile.hasMessageButton !== undefined
            ? { hasMessageButton: profile.hasMessageButton }
            : {}),
        }),
      },
      { requireAuth: true },
    );
    await setTabState(tabId, {
      outreachResolve: resolved,
      outreachError: null,
    });
    return resolved;
  } catch (err: any) {
    await setTabState(tabId, {
      outreachError: err?.message || 'Failed to resolve outreach context',
    });
    return null;
  }
}

export async function handleBindTarget(
  tabId: number,
  body: BindOutreachTargetRequest,
): Promise<OutreachTargetRecord> {
  const target = await authorizedExtensionFetch<OutreachTargetRecord>(
    '/outreach/targets/bind',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    { requireAuth: true },
  );

  const existingState = await getTabState(tabId);
  if (existingState?.profileDetection?.profile) {
    await handleResolveProfile(tabId, existingState.profileDetection.profile);
  }
  return target;
}

export async function handleUpdateTarget(
  tabId: number,
  targetId: string,
  body: UpdateOutreachTargetRequest,
): Promise<OutreachTargetRecord> {
  const target = await authorizedExtensionFetch<OutreachTargetRecord>(
    `/outreach/targets/${encodeURIComponent(targetId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
    { requireAuth: true },
  );

  const existingState = await getTabState(tabId);
  if (existingState?.profileDetection?.profile) {
    await handleResolveProfile(tabId, existingState.profileDetection.profile);
  }
  return target;
}

export async function handleObservedSend(
  tabId: number,
  kind: 'connect_sent' | 'referral_sent',
  profile: ExtractedProfileData,
): Promise<OutreachTargetRecord> {
  if (!(await hasStoredAuthToken())) {
    throw new Error('Authentication required to record outreach send');
  }

  const existingState = await getTabState(tabId);
  const resolved = existingState?.outreachResolve;

  const jobApplicationId =
    resolved?.target?.jobApplicationId ??
    (resolved?.matchedApplications?.length === 1
      ? resolved.matchedApplications[0].jobApplicationId
      : undefined);

  return handleBindTarget(tabId, {
    profileUrl: profile.profileUrl,
    platform: profile.platform,
    fullName: profile.fullName,
    headline: profile.headline,
    company: profile.company,
    externalHandle: profile.externalHandle,
    jobApplicationId,
    status: kind === 'connect_sent' ? 'CONNECT_SENT' : 'REFERRAL_SENT',
    connectionDegree: profile.connectionDegree,
  });
}
