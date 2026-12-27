export type RegistryRecordStatus = "ACTIVE" | "REVOKED" | "STOLEN" | "EXPIRED";

export interface MockRegistryRecord {
  docId: string;
  fullName: string;
  dob: string;
  expiryDate: string;
  status: RegistryRecordStatus;
  notes: string;
}

/**
 * [SIMULATED] Mock Issuer Registry containing sample records for testing
 * active, revoked, stolen, and expired documents.
 */
const MOCK_REGISTRY: Record<string, MockRegistryRecord> = {
  "SMP-901245": {
    docId: "SMP-901245",
    fullName: "ALEX MORGAN",
    dob: "1995-04-12",
    expiryDate: "2032-12-31",
    status: "ACTIVE",
    notes: "Active sample identity record",
  },
  "SMP-482910": {
    docId: "SMP-482910",
    fullName: "ALEX MORGAN",
    dob: "1995-04-12",
    expiryDate: "2030-12-31",
    status: "ACTIVE",
    notes: "Active sample identity record",
  },
  "ABCDE1234F": {
    docId: "ABCDE1234F",
    fullName: "ALEX MORGAN",
    dob: "1995-04-12",
    expiryDate: "2032-12-31",
    status: "ACTIVE",
    notes: "Active sample PAN-style record",
  },
  "123456789012": {
    docId: "123456789012",
    fullName: "ALEX MORGAN",
    dob: "1995-04-12",
    expiryDate: "2032-12-31",
    status: "ACTIVE",
    notes: "Active sample Aadhaar-style record",
  },
  "SMP-REV001": {
    docId: "SMP-REV001",
    fullName: "CHRIS TAYLOR",
    dob: "1992-07-19",
    expiryDate: "2031-06-30",
    status: "REVOKED",
    notes: "Revoked by sample issuer authority",
  },
  "SMP-STL002": {
    docId: "SMP-STL002",
    fullName: "PAT JORDAN",
    dob: "1990-11-03",
    expiryDate: "2031-09-15",
    status: "STOLEN",
    notes: "Reported lost/stolen in mock registry",
  },
  "SMP-EXP003": {
    docId: "SMP-EXP003",
    fullName: "SAM RILEY",
    dob: "1988-02-25",
    expiryDate: "2021-01-01",
    status: "EXPIRED",
    notes: "Document expired in mock registry",
  },
};

export interface RegistryCheckResult {
  simulated: true;
  found: boolean;
  status: RegistryRecordStatus | "NOT_FOUND";
  detailsMatched: boolean;
  reasons: string[];
  record?: MockRegistryRecord;
}

export function checkMockRegistry(params: {
  docId?: string;
  fullName?: string;
  dob?: string;
}): RegistryCheckResult {
  const id = (params.docId ?? "").trim().toUpperCase();
  if (!id || !MOCK_REGISTRY[id]) {
    return {
      simulated: true,
      found: false,
      status: "NOT_FOUND",
      detailsMatched: false,
      reasons: id
        ? [`ID ${id} not found in mock issuer registry`]
        : ["No ID number available for mock registry lookup"],
    };
  }

  const record = MOCK_REGISTRY[id];
  const reasons: string[] = [];
  let detailsMatched = true;

  if (record.status === "REVOKED") {
    reasons.push("Mock Registry: Document is REVOKED");
  } else if (record.status === "STOLEN") {
    reasons.push("Mock Registry: Document is reported STOLEN");
  } else if (record.status === "EXPIRED") {
    reasons.push("Mock Registry: Document is EXPIRED");
  }

  const name = (params.fullName ?? "").trim().toUpperCase();
  if (name && record.fullName.toUpperCase() !== name) {
    detailsMatched = false;
    reasons.push(
      `Mock Registry: Name mismatch (printed "${name}" vs registry "${record.fullName}")`
    );
  }

  const dob = (params.dob ?? "").trim();
  if (dob && record.dob !== dob) {
    detailsMatched = false;
    reasons.push(
      `Mock Registry: DOB mismatch (printed "${dob}" vs registry "${record.dob}")`
    );
  }

  return {
    simulated: true,
    found: true,
    status: record.status,
    detailsMatched,
    reasons,
    record,
  };
}

export function listMockRegistrySampleIds() {
  return Object.values(MOCK_REGISTRY).map((r) => ({
    docId: r.docId,
    status: r.status,
    notes: r.notes,
  }));
}
