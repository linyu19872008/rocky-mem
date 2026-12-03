package core

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/linyu19872008/rocky-mem/internal/errs"
)

// ArchiveInput soft-archives one memory or experience. Archiving keeps the row
// and its audit trail: it only removes the entry from retrieval. Physical
// deletion stays behind the explicit purge endpoint.
type ArchiveInput struct {
	UID    string `json:"uid"`
	Reason string `json:"reason,omitempty"`
}

// ArchiveResult reports which object was archived and its final status.
type ArchiveResult struct {
	UID    string `json:"uid"`
	Kind   string `json:"kind"`   // experience | memory
	Status string `json:"status"` // archived
}

// archiveDetail is the json: envelope written to audit.detail for an archive.
// from records the previous state, so re-archiving still shows "from":"archived"
// and the trail stays honest about no-ops.
type archiveDetail struct {
	V      int    `json:"v"`
	Kind   string `json:"kind"`
	From   string `json:"from"`
	To     string `json:"to"`
	Reason string `json:"reason"`
}

// Archive soft-archives a memory (m_…) or an experience (e_…). It is
// idempotent: archiving an already-archived entry succeeds and still writes one
// audit row, with from=archived.
func (s *Service) Archive(ctx context.Context, in ArchiveInput) (*ArchiveResult, error) {
	uid := strings.TrimSpace(in.UID)
	reason := strings.TrimSpace(in.Reason)
	if uid == "" {
		return nil, errs.New(errs.FieldRequired, "uid required", map[string]any{"field": "uid"})
	}

	switch {
	case strings.HasPrefix(uid, "e_"):
		e, err := s.Store.GetExperienceByUID(ctx, uid)
		if err != nil {
			return nil, err
		}
		if e == nil {
			return nil, errs.New(errs.NotFound, "experience not found", map[string]any{"uid": uid})
		}
		from := e.Trust
		if from != "archived" {
			if err := s.Store.UpdateExperienceTrust(ctx, e.ID, "archived"); err != nil {
				return nil, err
			}
		}
		// UpdateExperienceTrust already drops the doc on archived, but keeping
		// the explicit delete makes the invariant local to this call.
		if err := s.Store.DeleteSearchDoc(ctx, "experience", e.ID); err != nil {
			return nil, err
		}
		s.auditArchive(ctx, "experience", &e.ID, e.UID, from, reason)
		return &ArchiveResult{UID: e.UID, Kind: "experience", Status: "archived"}, nil

	case strings.HasPrefix(uid, "m_"):
		m, err := s.Store.GetMemoryByUID(ctx, uid)
		if err != nil {
			return nil, err
		}
		if m == nil {
			return nil, errs.New(errs.NotFound, "memory not found", map[string]any{"uid": uid})
		}
		from := m.Status
		if from != "archived" {
			if err := s.Store.UpdateMemoryStatus(ctx, m.ID, "archived"); err != nil {
				return nil, err
			}
		}
		if err := s.Store.DeleteSearchDoc(ctx, "memory", m.ID); err != nil {
			return nil, err
		}
		s.auditArchive(ctx, "memory", &m.ID, m.UID, from, reason)
		return &ArchiveResult{UID: m.UID, Kind: "memory", Status: "archived"}, nil
	}

	return nil, errs.New(errs.FieldInvalid, "uid must start with e_ or m_",
		map[string]any{"uid": uid})
}

// auditArchive writes the archive event. Audit failures never fail the
// archive: the entry is already gone from retrieval, and the caller's next
// repair pass (`doctor`) is a better place to notice a broken audit table.
func (s *Service) auditArchive(ctx context.Context, kind string, targetID *int64, uid, from, reason string) {
	body, err := json.Marshal(archiveDetail{V: 1, Kind: "archive", From: from, To: "archived", Reason: reason})
	if err != nil {
		return
	}
	_ = s.Store.InsertAudit(ctx, "archive", kind, targetID, uid, "json:"+string(body))
}
