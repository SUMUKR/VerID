# VeriID — Software Engineering Diagrams

## 1. Use Case Diagram

```mermaid
flowchart LR
    User(["User"])
    Admin(["Admin"])
    Public(["Public Viewer (No Login)"])
    Locker(["CivicVault Mock Locker"])

    subgraph VeriID["VeriID System"]
        UC1["Sign Up / Login / 2FA / Change Password"]
        UC2["Drag & Drop / Wizard Upload (1-5 Files)"]
        UC3["Track Live Progress & Correct OCR Fields"]
        UC4["Appeal Rejected / Not Authenticated Result"]
        UC5["Proceed to Next Step Form"]
        UC6["Create / Revoke Consent QR Share & Delete Doc"]
        UC7["Review Open Appeals & View Reports"]
        UC8["View Shared QR Claims"]
        UC9["Screen & Accept Verified/Approved Docs"]
    end

    User --> UC1
    User --> UC2
    User --> UC3
    User --> UC4
    User --> UC5
    User --> UC6
    Admin --> UC1
    Admin --> UC7
    Public --> UC8
    Locker --> UC9
```

## 2. Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    USERS ||--o{ DOCUMENTS : uploads
    USERS ||--o{ APPEALS : submits
    USERS ||--o{ SHARE_TOKENS : creates
    DOCUMENTS ||--o{ VERIFICATION_CHECKS : has
    DOCUMENTS ||--o{ FIELD_CORRECTIONS : has
    DOCUMENTS ||--o{ LEDGER_ENTRIES : records
    DOCUMENTS ||--o{ APPEALS : receives
    DOCUMENTS ||--o{ SHARE_TOKENS : shared_via
    DOCUMENTS ||--o| LOCKER_ITEMS : accepted_into

    USERS {
        uuid id PK
        string email UK
        string password_hash
        string role
        int token_version
        boolean totp_enabled
    }
    DOCUMENTS {
        uuid id PK
        uuid user_id FK
        string doc_type
        string status
        boolean is_signed
        boolean admin_approved
        string file_sha256
        string id_number_hash
        string id_number_masked
        int risk_score
    }
    VERIFICATION_CHECKS {
        uuid id PK
        uuid document_id FK
        string stage
        string status
        float confidence
        jsonb details_json
    }
    LEDGER_ENTRIES {
        uuid id PK
        int seq_num UK
        uuid document_id FK
        string event_type
        string prev_hash
        string entry_hash UK
    }
    APPEALS {
        uuid id PK
        uuid document_id FK
        uuid user_id FK
        string status
        uuid reviewed_by FK
    }
    SHARE_TOKENS {
        uuid id PK
        uuid document_id FK
        string token_hash UK
        jsonb claims_json
        timestamp expires_at
        timestamp revoked_at
    }
    LOCKER_ITEMS {
        uuid id PK
        uuid document_id FK
        string doc_type
        string verification_status
        int risk_score
    }
    AUDIT_LOGS {
        uuid id PK
        uuid actor_id
        string action
        string resource_type
        uuid resource_id
    }
```

## 3. Class Diagram (Core Services)

```mermaid
classDiagram
    class AuthService {
        +registerUser()
        +loginUser()
        +changePassword()
        +setup2FA()
        +enable2FA()
    }
    class DocumentService {
        +createDocumentSubmission()
        +listUserDocuments()
        +getUserDocumentDetail()
        +correctDocumentField()
        +deleteUserDocument()
        +getNextStepEligibility()
    }
    class VerificationWorker {
        +processVerification()
        +verifySignedQr()
        +checkMockRegistry()
        +appendLedgerEntry()
    }
    class LockerService {
        +screenForLocker()
        +getLockerStatus()
        +listLockerItems()
    }
    class ShareService {
        +createShareToken()
        +resolvePublicShareToken()
        +revokeShareToken()
    }
    DocumentService --> VerificationWorker : enqueues BullMQ
    LockerService --> DocumentService : submits & gates
```

## 4. Sequence Diagram (Automatic Verification & Locker Screening)

```mermaid
sequenceDiagram
    actor U as User / Mock Locker
    participant API as Node.js API
    participant Q as Redis BullMQ
    participant W as Worker
    participant AI as FastAPI (Python 3.13)
    participant DB as PostgreSQL

    U->>API: Upload 1-5 files (magic-byte validated)
    API->>DB: Save AES-256-GCM paths + QUEUED
    API->>Q: Enqueue job
    Q->>W: Dequeue job
    W->>AI: POST /analyze/quality-ocr
    AI-->>W: Quality + OCR fields
    W->>AI: POST /analyze/fraud-face
    AI-->>W: ELA, Copy-Move, Face/Liveness, QR
    W->>W: Verify Ed25519 + Mock Registry + Duplicates
    W->>DB: Transaction: Set VERIFIED/REJECTED/NOT_AUTHENTICATED/RETAKE + Ledger
    W-->>API: Redis Pub/Sub -> WebSocket update
    API-->>U: Live status + Locker acceptance gate
```

## 5. Activity Diagram (Automatic Decision Engine)

```mermaid
flowchart TD
    Start(["Start"]) --> Q{"Quality OK?"}
    Q -->|No| Retake["RETAKE"]
    Q -->|Yes| SigBad{"Signed QR Invalid or Altered Text?"}
    SigBad -->|Yes| Reject["REJECTED"]
    SigBad -->|No| RegBad{"Revoked / Stolen / Expired / False ID?"}
    RegBad -->|Yes| Reject
    RegBad -->|No| HighRisk{"Risk >= 70?"}
    HighRisk -->|Yes| Reject
    HighRisk -->|No| Signed{"Valid Ed25519 Signature?"}
    Signed -->|No / Uncertain| NotAuth["NOT_AUTHENTICATED"]
    Signed -->|Yes| Verified["VERIFIED + Ledger + Locker Eligible"]
```

## 6. Data Flow Diagram (Level 1)

```mermaid
flowchart LR
    U(["User"]) -->|Docs + Selfie| P1["1.0 Magic-Byte & AES Encryption"]
    P1 --> D1[("Encrypted Storage")]
    P1 --> P2["2.0 AI Quality, OCR & Fraud"]
    P2 --> P3["3.0 Signature, Registry & Decision"]
    P3 --> D2[("PostgreSQL + Ledger")]
    P3 --> L(["CivicVault Mock Locker"])
    U -->|Appeal| P4["4.0 Admin Appeals & Reports"]
    Admin(["Admin"]) --> P4
```

## 7. Deployment Diagram (Docker Compose — 8 GB Laptop Profile)

```mermaid
flowchart TB
    subgraph Docker["Docker Compose (Total Cap ~2.5 GB RAM)"]
        FE["verid-frontend (React + Vite)<br/>mem_limit: 256m"]
        API["verid-backend (Node.js 22)<br/>mem_limit: 384m"]
        WRK["verid-worker (BullMQ)<br/>mem_limit: 384m"]
        AI["verid-ai (Python 3.13 + OpenCV + Tesseract)<br/>mem_limit: 1024m"]
        PG[("verid-postgres (16-alpine)<br/>mem_limit: 512m")]
        RD[("verid-redis (7-alpine)<br/>mem_limit: 256m")]
    end
    FE --> API
    API --> PG
    API --> RD
    WRK --> RD
    WRK --> PG
    WRK --> AI
```
