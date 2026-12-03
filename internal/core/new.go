package core

import (
	"context"

	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/termmap"
)

// NewService builds a Service with the embedded term map when available.
func NewService(st store.Store) *Service {
	svc := &Service{Store: st}
	if m, err := termmap.LoadDefault(); err == nil {
		svc.Terms = m
	}
	return svc
}

// Warm exercises the term map and FTS paths so the first agent query does not
// pay the cold-start cost (measured ~4s on a 600KB live store).
func (s *Service) Warm(ctx context.Context) {
	if s.Terms != nil {
		s.Terms.Expand("configmap rollout configuration 配置")
	}
	for _, kind := range []string{"memory", "experience", "chunk"} {
		_, _ = s.Store.SearchCandidates(ctx, "configmap", kind, 1)
	}
}
