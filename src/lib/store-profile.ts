export type StoreProfile = {
  name: string;
  address: string;
  state_code: string;
  gstin: string;
  drug_license_no_1: string;
};

export function hasStoreIdentity(profile: Partial<StoreProfile> | null | undefined): boolean {
  return Boolean(profile?.name?.trim() && profile.address?.trim() && /^\d{2}$/.test(profile.state_code ?? ''));
}
