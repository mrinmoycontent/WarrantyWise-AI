/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type DocumentType =
  | 'invoice'
  | 'warranty_card'
  | 'warranty_booklet'
  | 'service_record'
  | 'receipt'
  | 'extended_contract'
  | 'unknown';

export type ExtractionStatus = 'success' | 'partial' | 'failed' | 'needs_verification';

export interface PurchaseInfo {
  customer_name: string | null;
  retailer_name: string | null;
  invoice_number: string | null;
  order_id: string | null;
  purchase_date: string | null;
  delivery_date: string | null;
  price: number | null;
  currency: string | null;
}

export interface ExtractedProductInfo {
  name: string;
  brand: string;
  model: string | null;
  serial_number: string | null;
  category: string | null;
  quantity: number | null;
}

export interface ExtractedWarrantyInfo {
  provider: string | null;
  type: 'manufacturer' | 'extended' | 'retailer' | 'commercial' | 'none' | null;
  duration_months: number | null;
  start_date: string | null;
  end_date: string | null;
  parts_coverage: string | null;
  labour_coverage: string | null;
  special_coverage: string | null;
  exclusions: string[];
  conditions: string[];
  claim_procedure: string | null;
  required_documents: string[];
  service_contacts: {
    phone?: string | null;
    email?: string | null;
    portal_url?: string | null;
    physical_address?: string | null;
  };
}

export interface EvidenceCitation {
  field: string;
  page_number: number;
  source_quote: string;
}

export interface ConflictItem {
  field: string;
  description: string;
}

export interface VerificationItem {
  field: string;
  reason: string;
  suggested_action: string;
}

export interface DocumentExtractionResult {
  document_type: DocumentType;
  extraction_status: ExtractionStatus;
  purchase: PurchaseInfo;
  product: ExtractedProductInfo;
  warranty: ExtractedWarrantyInfo;
  field_confidence: Record<string, number>;
  evidence: EvidenceCitation[];
  missing_information: string[];
  conflicts: ConflictItem[];
  verification_required: VerificationItem[];
  raw_notes?: string;
}

export type WarrantyStatus =
  | 'active'
  | 'expiring_soon'
  | 'expired'
  | 'pending_verification'
  | 'unknown'
  | 'unregistered'
  | 'disputed';

export type FieldSourceOrigin =
  | 'extracted_invoice'
  | 'extracted_receipt'
  | 'extracted_warranty_document'
  | 'extracted_service_record'
  | 'manual_entry'
  | 'edited_by_user';

export type FieldVerificationState =
  | 'document_verified'
  | 'user_unverified'
  | 'unverified'
  | 'missing';

export interface FieldProvenanceEntry {
  source: FieldSourceOrigin;
  verificationStatus: FieldVerificationState;
  documentId?: string;
  documentName?: string;
  documentType?: DocumentType;
  updatedAt?: string;
}

export interface ProductItem {
  id: string;
  userId: string;
  name: string;
  brand: string;
  model: string;
  serialNumber: string;
  category: string;
  purchaseDate: string;
  retailer: string;
  purchasePrice: number;
  currency: string;
  invoiceNumber: string;
  createdAt: string;
  updatedAt: string;
  imageThumbnail?: string;
  status: WarrantyStatus;
  warrantyId?: string;
  documentIds: string[];
  entrySource?: 'manual' | 'document_scan' | 'mixed';
  fieldProvenance?: Record<string, FieldProvenanceEntry>;
}

export interface ExtendedWarrantyDetails {
  provider: string;
  policyNumber?: string;
  durationMonths: number;
  startDate: string;
  endDate: string;
  coverageDetails: string;
}

export interface WarrantyRecord {
  id: string;
  productId: string;
  userId: string;
  provider: string;
  warrantyType: 'manufacturer' | 'extended' | 'seller' | 'protection_plan' | 'retailer' | 'commercial';
  durationMonths: number;
  startDate: string;
  endDate: string;
  commencementBasis?: 'purchase_date' | 'delivery_date' | 'registration_date' | 'pending_verification' | 'custom';
  extendedWarranty?: ExtendedWarrantyDetails;
  partsCoverage: string;
  labourCoverage: string;
  specialCoverage?: string;
  exclusions: string[];
  conditions: string[];
  claimProcedure: string;
  requiredDocuments: string[];
  serviceContacts: {
    phone?: string;
    email?: string;
    portalUrl?: string;
    address?: string;
  };
  policyTermsExcerpt?: string;
  policyDocumentId?: string;
  warrantyDocumentRef?: string;
  sourceDocumentId?: string;
  sourceDocumentName?: string;
  sourceDocumentType?: DocumentType;
  hasPolicyDocument?: boolean;
  verificationStatus?: 'verified_policy' | 'extracted_from_invoice' | 'manual_unverified';
  entrySource?: 'manual' | 'document_scan' | 'mixed';
  fieldProvenance?: Record<string, FieldProvenanceEntry>;
  createdAt: string;
  updatedAt: string;
}

export interface UploadedDocument {
  id: string;
  userId: string;
  productId?: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  fileDataUrl: string; // Base64 or object URL
  storagePath?: string; // Firebase Storage reference path
  downloadUrl?: string; // Firebase Storage public/signed download URL
  documentType: DocumentType;
  uploadedAt: string;
  extractionResult?: DocumentExtractionResult;
  verifiedByUser: boolean;
}

export type ClaimStatus =
  | 'potentially_covered'
  | 'potentially_excluded'
  | 'expired'
  | 'insufficient_information'
  | 'manual_review_required'
  | 'draft'
  | 'submitted'
  | 'in_progress'
  | 'approved'
  | 'rejected'
  | 'resolved';

export type WarrantyValidity = 'valid' | 'expired' | 'uncertain' | 'insufficient_information';

export interface PolicyClauseCitation {
  document_name: string;
  page_number?: number | null;
  exact_supporting_text: string;
  is_verified_clause: boolean;
  source_type: 'uploaded_document' | 'ai_interpretation';
  relevance: string;
}

export interface ConfirmedCoverageItem {
  aspect: string;
  supporting_clause: PolicyClauseCitation;
  reasoning: string;
}

export interface PotentialCoverageItem {
  aspect: string;
  supporting_clause?: PolicyClauseCitation;
  conditions_needed: string;
  reasoning: string;
}

export interface PotentialExclusionItem {
  exclusion_text: string;
  cited_clause?: PolicyClauseCitation;
  risk_level: 'low' | 'medium' | 'high';
  why_not_automatic_rejection: string;
  mitigation_or_clarification: string;
}

export interface UnknownInformationItem {
  item: string;
  impact_on_coverage: string;
  suggested_clarification: string;
}

export interface SeparatedCoverageAssessment {
  confirmed_coverage: ConfirmedCoverageItem[];
  potential_coverage: PotentialCoverageItem[];
  potential_exclusions: PotentialExclusionItem[];
  unknown_information: UnknownInformationItem[];
}

export interface CoverageAnalysis {
  covered_aspects: string[];
  cited_clauses: string[];
  reasoning: string;
}

export interface ExclusionAnalysis {
  potential_exclusions: string[];
  cited_exclusions: string[];
  risk_rating: 'low' | 'medium' | 'high';
  reasoning: string;
}

export interface RiskFlag {
  severity: 'info' | 'warning' | 'critical';
  flag: string;
  explanation: string;
}

export interface SafeRecommendedAction {
  step: number;
  title: string;
  description: string;
  urgency: 'immediate' | 'standard' | 'optional';
  safety_precaution?: string;
  rma_dependent?: boolean;
}

export type RecommendedAction = SafeRecommendedAction;

export type EvidenceStatus =
  | 'provided'
  | 'missing_and_required'
  | 'recommended'
  | 'not_applicable';

export interface EvidenceChecklistItem {
  item: string;
  status: EvidenceStatus;
  reason: string;
  required_by_policy?: boolean;
  policy_citation?: string;
}

export interface ClaimDraft {
  subject: string;
  recipient_type: string;
  body: string;
  evidence_attachments_list: string[];
  requested_resolution: string;
  legal_basis_summary: string;
}

export interface FinalAssessment {
  status: 'potentially_covered' | 'potentially_excluded' | 'expired' | 'insufficient_information' | 'manual_review_required';
  overall_reasoning: string;
  supporting_clauses: PolicyClauseCitation[];
  evidence_gaps: string[];
  confidence_score: number;
  uncertainty_factors: string[];
  recommended_actions: SafeRecommendedAction[];
  requires_human_verification: boolean;
  human_verification_reasons: string[];
}

export interface ClaimCopilotAnalysis {
  claim_status: 'potentially_covered' | 'potentially_excluded' | 'expired' | 'insufficient_information' | 'manual_review_required';
  summary: string;
  warranty_validity: WarrantyValidity;
  coverage_assessment: SeparatedCoverageAssessment;
  coverage_analysis: CoverageAnalysis;
  exclusion_analysis: ExclusionAnalysis;
  missing_information: string[];
  follow_up_questions: string[];
  risk_flags: RiskFlag[];
  recommended_actions: SafeRecommendedAction[];
  evidence_checklist: EvidenceChecklistItem[];
  claim_draft: ClaimDraft;
  requires_human_verification: boolean;
  verification_notes?: string;
  final_assessment: FinalAssessment;
}

export interface ClaimRecord {
  id: string;
  productId: string;
  warrantyId?: string;
  userId: string;
  title: string;
  reportedProblem: string;
  problemDate: string;
  symptoms: string[];
  previousRepairs?: string;
  physicalDamage?: string;
  status: ClaimStatus;
  productSnapshot?: ProductItem;
  warrantySnapshot?: WarrantyRecord;
  copilotAnalysis?: ClaimCopilotAnalysis;
  claimDraft?: ClaimDraft;
  userApproved: boolean;
  submissionDate?: string;
  resolutionDate?: string;
  resolutionNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceRecord {
  id: string;
  productId: string;
  userId: string;
  claimId?: string;
  serviceDate: string;
  serviceProvider: string;
  serviceType: 'repair' | 'inspection' | 'replacement' | 'maintenance' | 'recall';
  partsReplaced: string[];
  cost: number;
  currency: string;
  coveredUnderWarranty: boolean;
  technicianNotes: string;
  invoiceOrWorkOrderNumber?: string;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  productId?: string;
  claimId?: string;
  type: 'warranty_expiry' | 'claim_update' | 'action_required' | 'evidence_alert' | 'system';
  title: string;
  message: string;
  date: string;
  read: boolean;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  linkTarget?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  consentAiProcessing: boolean;
  emailNotifications: boolean;
  expiryAlertThresholdDays: number; // e.g. 30 days
}
