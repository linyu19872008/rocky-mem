package core

import (
	"context"
	"fmt"
	"sort"
	"strings"
)

// BrowseInput lists memories, experiences and/or sources for the library UI.
type BrowseInput struct {
	Kinds  []string `json:"kinds,omitempty"`  // memory | experience | source; default memory+experience
	Trusts []string `json:"trusts,omitempty"` // experience trusts; default ["active"]
	Q      string   `json:"q,omitempty"`      // case-insensitive title/preview filter
	Lang   string   `json:"lang,omitempty"`   // optional language prefix, e.g. zh / en
	Sort   string   `json:"sort,omitempty"`   // updated (default) | title
	Limit  int      `json:"limit,omitempty"`
	Offset int      `json:"offset,omitempty"`
}

// BrowseItem is one library card.
type BrowseItem struct {
	UID         string  `json:"uid"`
	Kind        string  `json:"kind"` // memory | experience | source
	Title       string  `json:"title"`
	Trust       string  `json:"trust,omitempty"`
	Subtype     string  `json:"subtype,omitempty"` // mem_type, exp_type or source format
	Preview     string  `json:"preview,omitempty"`
	Lang        string  `json:"lang,omitempty"`
	Pinned      bool    `json:"pinned,omitempty"`
	RatingAvg   float64 `json:"rating_avg,omitempty"`
	RatingCount int     `json:"rating_count,omitempty"`
	UpdatedAt   int64   `json:"updated_at"`
}

// BrowseResult is the library listing payload.
type BrowseResult struct {
	Items []BrowseItem `json:"items"`
	Total int          `json:"total"`
}

// Browse returns recent memories/experiences without requiring a search query.
func (s *Service) Browse(ctx context.Context, in BrowseInput) (*BrowseResult, error) {
	kinds := normalizeBrowseKinds(in.Kinds)
	trusts := in.Trusts
	if len(trusts) == 0 {
		trusts = []string{"active"}
	}
	limit := in.Limit
	if limit <= 0 {
		limit = 40
	}
	if limit > 200 {
		limit = 200
	}
	q := strings.ToLower(strings.TrimSpace(in.Q))
	lang := strings.ToLower(strings.TrimSpace(in.Lang))

	var items []BrowseItem
	wantMem := kinds["memory"]
	wantExp := kinds["experience"]
	wantSrc := kinds["source"]

	// Fetch extra then filter so the q/lang filter still fills a page.
	fetch := limit * 3
	if fetch < 60 {
		fetch = 60
	}
	if fetch > 500 {
		fetch = 500
	}

	if wantMem {
		mems, err := s.Store.ListAllActiveMemory(ctx)
		if err != nil {
			return nil, err
		}
		for _, m := range mems {
			preview := trunc(strings.TrimSpace(m.BodyMD), 160)
			it := BrowseItem{
				UID: m.UID, Kind: "memory", Title: m.Title, Trust: m.Status,
				Subtype: m.MemType, Preview: preview, Lang: m.Lang, Pinned: m.Pinned, UpdatedAt: m.CreatedAt,
			}
			if m.TLastUsed != nil && *m.TLastUsed > it.UpdatedAt {
				it.UpdatedAt = *m.TLastUsed
			}
			if q != "" && !browseMatch(q, it.Title, it.Preview, it.Subtype) {
				continue
			}
			if lang != "" && !strings.HasPrefix(strings.ToLower(it.Lang), lang) {
				continue
			}
			items = append(items, it)
		}
	}

	if wantExp {
		exps, err := s.Store.ListExperiencesByTrust(ctx, trusts, fetch)
		if err != nil {
			return nil, err
		}
		for _, e := range exps {
			preview := firstNonEmpty(e.Symptom, e.FixMD, e.AppliesWhen)
			it := BrowseItem{
				UID: e.UID, Kind: "experience", Title: e.Title, Trust: e.Trust,
				Subtype: e.ExpType, Preview: trunc(preview, 160), UpdatedAt: e.TCreated,
				RatingAvg: ratingAvg(e), RatingCount: e.RatingCount,
			}
			if e.TLastUsed != nil && *e.TLastUsed > it.UpdatedAt {
				it.UpdatedAt = *e.TLastUsed
			}
			if q != "" && !browseMatch(q, it.Title, it.Preview, it.Subtype) {
				continue
			}
			if lang != "" && !strings.HasPrefix(strings.ToLower(it.Lang), lang) {
				continue
			}
			items = append(items, it)
		}
	}

	if wantSrc {
		// Sources entered the library last: an import that cannot be browsed is
		// a blind spot, not a feature.
		srcs, err := s.Store.ListSources(ctx, fetch)
		if err != nil {
			return nil, err
		}
		for _, src := range srcs {
			it := BrowseItem{
				UID: src.UID, Kind: "source", Title: src.Title, Subtype: src.Format,
				Preview: fmt.Sprintf("%d chunks", src.ChunkCount), Lang: src.Lang,
				UpdatedAt: src.CreatedAt,
			}
			if q != "" && !browseMatch(q, it.Title, it.Preview, it.Subtype) {
				continue
			}
			if lang != "" && !strings.HasPrefix(strings.ToLower(it.Lang), lang) {
				continue
			}
			items = append(items, it)
		}
	}

	sort.SliceStable(items, func(i, j int) bool {
		if items[i].Pinned != items[j].Pinned {
			return items[i].Pinned
		}
		if in.Sort == "title" {
			return strings.ToLower(items[i].Title) < strings.ToLower(items[j].Title)
		}
		return items[i].UpdatedAt > items[j].UpdatedAt
	})
	total := len(items)
	offset := in.Offset
	if offset < 0 {
		offset = 0
	}
	if offset > total {
		offset = total
	}
	end := offset + limit
	if end > total {
		end = total
	}
	return &BrowseResult{Items: items[offset:end], Total: total}, nil
}

func normalizeBrowseKinds(kinds []string) map[string]bool {
	out := map[string]bool{}
	for _, k := range kinds {
		switch strings.ToLower(strings.TrimSpace(k)) {
		case "memory", "memories", "m":
			out["memory"] = true
		case "experience", "experiences", "e", "exp":
			out["experience"] = true
		case "source", "sources", "s", "corpus":
			out["source"] = true
		}
	}
	if len(out) == 0 {
		out["memory"] = true
		out["experience"] = true
	}
	return out
}

func browseMatch(q, title, preview, subtype string) bool {
	return strings.Contains(strings.ToLower(title), q) ||
		strings.Contains(strings.ToLower(preview), q) ||
		strings.Contains(strings.ToLower(subtype), q)
}

func firstNonEmpty(parts ...string) string {
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			return p
		}
	}
	return ""
}
