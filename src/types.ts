export type ID = string

/* ------------------------------------------------------------------ */
/* Company & organisation                                              */
/* ------------------------------------------------------------------ */

export interface Company {
  id: ID
  /** CO01, CO02 … (auto-generated). */
  code: string
  name: string
  brand: string
  tagline: string
  /** Tag lines after the first. */
  extraTaglines?: string[]
  sector?: string
  owner: string
  /** Salutation shown before the owner's name (from the Salutations list). */
  ownerSalutation: string
  /** Legal form of the business (from the Company Types list). */
  companyType: string
  gstin: string
  pan: string
  msme: string
  email: string
  mobile: string
  address1: string
  address2: string
  city: string
  taluka: string
  district: string
  state: string
  country: string
  pin: string
  website: string
  whatsapp: string
  facebook: string
  instagram: string
  linkedin: string
  youtube: string
  currency: string
  /*
   * Richer profile data. Optional so older saved profiles still load; they are
   * filled from the single-value fields above (see lib/company.ts), and the
   * single-value fields are kept in step on save for printing.
   */
  owners?: CompanyOwner[]
  contacts?: CompanyContact[]
  registrations?: RegistrationEntry[]
  documents?: PartyDocument[]
  socialLinks?: SocialLink[]
}

/** Proprietor, partner or director. */
export interface CompanyOwner {
  id: ID
  /** OWN-01, OWN-02 … */
  code: string
  salutation: string
  name: string
  /** Role in the business, e.g. Managing Director, Working Partner. */
  designation?: string
  mobile: string
  email: string
  /** Shareholding (company) or profit share (partnership), in percent. */
  share?: number
  /** Part of profit and loss, in percent (one figure for both). */
  profit?: number
  loss?: number
  /** Part of the work, in percent. */
  working?: number
  /** Identity and other papers of this person. */
  documents?: PartyDocument[]
}
/** A department-wise contact point of the company. */
export interface CompanyContact {
  id: ID
  department: string
  /** Contact person or label, e.g. "Accounts desk". */
  label: string
  email: string
  mobile: string
  whatsapp: string
}
export interface SocialLink {
  id: ID
  platform: string
  url: string
}

export interface Branch {
  id: ID
  /** The company this branch belongs to; its departments and designations follow it. */
  companyId: ID
  /** BR01, BR02 … (auto-generated). */
  code: string
  name: string
  /** Main phone number; kept equal to `telephone` for older screens. */
  contact: string
  /** Address line 1. */
  address: string
  status: 'Open' | 'Closed'
  /* Optional so branches saved before the full branch form still load. */
  description?: string
  telephone?: string
  fax?: string
  contacts?: BranchContact[]
  documents?: PartyDocument[]
  country?: string
  state?: string
  district?: string
  taluka?: string
  city?: string
  pin?: string
  address2?: string
}
/** A contact person at a branch. */
export interface BranchContact {
  id: ID
  name: string
  mobile: string
  whatsapp: string
  email: string
}
export interface Department {
  id: ID
  companyId: ID
  /** A–K; empty for a department added beyond that list. */
  code: string
  /** Branches where the department works. */
  branchIds: ID[]
  name: string
  documents?: PartyDocument[]
}
export interface Designation {
  id: ID
  branchId: ID
  departmentId: ID
  name: string
  salutation?: string
  person: string
  contact: string
}

/* ------------------------------------------------------------------ */
/* Drop-down lists (managed under Admin / Security)                    */
/* ------------------------------------------------------------------ */

export type DropdownKey = 'documentTypes' | 'companyTypes' | 'departments' | 'designations' | 'salutations' | 'customerTypes' | 'leadSources' | 'lostReasons' | 'contactMethods' | 'dealerCategories' | 'tenderTypes' | 'sectors' | 'mainDepartments'
/** Places a document type can be offered. */
export type DocSection = 'owner' | 'company' | 'branch' | 'department' | 'sales' | 'hr'
/** How a company type lays out its owners: one owner with no split, or several partners/directors with percentages. */
export type CompanyLayout = 'single_owner' | 'multi_partner'
export interface DropdownItem {
  id: ID
  label: string
  active: boolean
  /** Document types only: the sections where the type is offered. */
  sections?: DocSection[]
  /** Company types only. */
  layout?: CompanyLayout
}
/** Master option lists, each kept in display order. */
export type DropdownLists = Record<DropdownKey, DropdownItem[]>

/* ------------------------------------------------------------------ */
/* Managed documents                                                   */
/* ------------------------------------------------------------------ */

/** One earlier version of a managed document, kept when the document is updated. Never deleted by an update. */
export interface DocumentVersion {
  /** Key of the stored file (IndexedDB). */
  id?: ID
  number?: string
  fileName: string
  mime?: string
  size?: number
  /** When this version was originally uploaded. */
  uploadedAt?: string
  uploadedBy?: string
  /** When a newer version took its place, and by whom. */
  replacedAt: string
  replacedBy?: string
}

/** A registration (GST, PAN, MSME or a custom licence) with its number and versioned certificate. `type` is its title. */
export interface RegistrationEntry extends PartyDocument {
  /** 'gst' | 'pan' | 'msme' for the fixed rows, an id for custom ones. */
  key: string
  custom?: boolean
}

/** A document slot (e.g. "PAN Card") holding its current file plus every earlier version. */
export interface PartyDocument {
  /** The stored document this entry came from (Supabase); missing until first saved. */
  docId?: ID
  /** Key of the stored file (IndexedDB). Missing on entries saved before files were kept. */
  id?: ID
  type: string
  /** Code the system gives the document when it is first saved, e.g. DOC-0001. Missing until then. */
  code?: string
  /** The document's own number as typed, e.g. the Aadhar or PAN number. Optional. */
  number?: string
  fileName: string
  mime?: string
  size?: number
  uploadedAt?: string
  uploadedBy?: string
  /** Earlier versions, oldest first. */
  history?: DocumentVersion[]
}
/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */

export type Access = 'none' | 'view' | 'edit'
export interface Role {
  id: ID
  name: string
  description: string
  access: Record<string, Access>
}
export interface User {
  id: ID
  username: string
  password: string
  name: string
  roleId: ID
  email: string
  status: 'Active' | 'Disabled'
  /** The company this user is currently working in. */
  companyId: ID
}
export interface ActivityEntry {
  id: ID
  at: string
  user: string
  action: 'Created' | 'Updated' | 'Deleted' | 'Restored' | 'Login' | 'Logout' | 'System'
  entity: string
  detail: string
  /** Set for changes to one company's data; left out for things common to all companies. */
  companyId?: ID
}
export interface TrashEntry {
  id: ID
  collection: string
  label: string
  deletedAt: string
  deletedBy: string
  companyId?: ID
  record: Record<string, unknown>
}
/* ------------------------------------------------------------------ */
/* Database                                                            */
/* ------------------------------------------------------------------ */

export interface Database {
  version: number
  seededAt: string
  /** Common to all companies. */
  financialYearStart: string
  dropdowns: DropdownLists
  companies: Company[]
  branches: Branch[]
  departments: Department[]
  designations: Designation[]
  roles: Role[]
  users: User[]
  activity: ActivityEntry[]
  trash: TrashEntry[]
}

/** Collections whose rows are plain `{ id }` records (everything but singletons). */
export type CollectionKey = {
  [K in keyof Database]: Database[K] extends Array<{ id: string }> ? K : never
}[keyof Database]
