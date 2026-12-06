/** Cuerpo de POST /branches/create (HAG-128). Los opcionales vacíos no se envían. */
export type CreateBranchPayload = {
  organizationId: string;
  name: string;
  code?: string;
  email?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  country: string;
  postalCode?: string;
  latitude?: number;
  longitude?: number;
  timezone: string;
};

/** Sucursal tal como la devuelve el backend. */
export type Branch = {
  id: string;
  organizationId: string;
  name: string;
  code: string | null;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  country: string;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  status: string;
  createdAt: string;
  updatedAt: string;
};

export type branchMinimalList = {
	id: string
	name: string
	code: string
	status: string
}
