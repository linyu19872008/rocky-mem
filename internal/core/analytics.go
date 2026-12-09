package core

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/linyu19872008/rocky-mem/internal/auditdetail"
	"github.com/linyu19872008/rocky-mem/internal/errs"
	"github.com/linyu19872008/rocky-mem/internal/store"
)

// AnalyticsInput is one time-window query. To is exclusive.
type AnalyticsInput struct {
	From     int64
	To       int64
	Bucket   string // day | week | month; empty auto-selects
	TZOffset int    // minutes east of UTC, e.g. Asia/Shanghai = 480
}

type AnalyticsResult struct {
	Schema    int                `json:"schema"`
	Range     AnalyticsRange     `json:"range"`
	Summary   AnalyticsSummary   `json:"summary"`
	Series    AnalyticsSeries    `json:"series"`
	Breakdown AnalyticsBreakdown `json:"breakdown"`
	Meta      AnalyticsMeta      `json:"meta"`
}

type AnalyticsRange struct {
	From     int64  `json:"from"`
	To       int64  `json:"to"`
	Bucket   string `json:"bucket"`
	TZOffset int    `json:"tz_offset"`
}

type AnalyticsSummary struct {
	ActiveTotal      int      `json:"active_total"`
	ActiveMemory     int      `json:"active_memory"`
	ActiveExperience int      `json:"active_experience"`
	ActiveSource     int      `json:"active_source"`
	Created          int      `json:"created"`
	CreatedDelta     int      `json:"created_delta"`
	CreatedPrevious  int      `json:"created_previous"`
	Searches         int      `json:"searches"`
	SearchesDelta    int      `json:"searches_delta"`
	SearchesPrevious int      `json:"searches_previous"`
	ZeroHitRate      *float64 `json:"zero_hit_rate"`
	ZeroHitRateDelta *float64 `json:"zero_hit_rate_delta"`
	HitRate          *float64 `json:"hit_rate"`
	HitRateDelta     *float64 `json:"hit_rate_delta"`
	OpenGaps         int      `json:"open_gaps"`
	ResolvedGaps     int      `json:"resolved_gaps"`
	IgnoredGaps      int      `json:"ignored_gaps"`
	PendingReview    int      `json:"pending_review"`
	Reviewed         int      `json:"reviewed"`
	ReviewedDelta    int      `json:"reviewed_delta"`
	ReviewedPrevious int      `json:"reviewed_previous"`
}

type AnalyticsSeries struct {
	Buckets []string `json:"buckets"`
	Created struct {
		Memory     []int `json:"memory"`
		Experience []int `json:"experience"`
		Source     []int `json:"source"`
	} `json:"created"`
	Search struct {
		Total     []int `json:"total"`
		ZeroHit   []int `json:"zero_hit"`
		Uncounted []int `json:"uncounted"`
	} `json:"search"`
	Review struct {
		Approved []int `json:"approved"`
		Rejected []int `json:"rejected"`
	} `json:"review"`
	Gaps struct {
		New      []int `json:"new"`
		Resolved []int `json:"resolved"`
		Ignored  []int `json:"ignored"`
		Reopened []int `json:"reopened"`
	} `json:"gaps"`
}

type AnalyticsBreakdown struct {
	Trust []store.TrustCount `json:"trust"`
	Types []store.TypeCount  `json:"types"`
	Tags  []store.TagCount   `json:"tags"`
}

type AnalyticsMeta struct {
	LegacySearchRows int  `json:"legacy_search_rows"`
	AuditRows        int  `json:"audit_rows"`
	Truncated        bool `json:"truncated"`
}

type analyticsBucket struct {
	start int64
	label string
}

type auditAnalysis struct {
	searches     int
	counted      int
	zeroHits     int
	uncounted    int
	approved     int
	rejected     int
	gapState     map[string]string
	gapNew       map[string]bool
	searchTotal  []int
	searchZero   []int
	searchNoData []int
	reviewOK     []int
	reviewReject []int
	gapNewBucket []int
	gapResolved  []int
	gapIgnored   []int
	gapReopened  []int
}

// Analytics aggregates the overview dashboard. It deliberately returns only
// counts: no memory bodies, queries or project paths leave the server.
func (s *Service) Analytics(ctx context.Context, in AnalyticsInput) (*AnalyticsResult, error) {
	if in.From <= 0 || in.To <= 0 || in.To <= in.From {
		return nil, errs.New(errs.FieldInvalid, "from and to must be positive and from < to", nil)
	}
	if in.To-in.From > 366*24*60*60 {
		return nil, errs.New(errs.FieldInvalid, "range must be 366 days or less", nil)
	}
	if in.TZOffset < -840 || in.TZOffset > 840 {
		return nil, errs.New(errs.FieldInvalid, "tz_offset must be between -840 and 840", nil)
	}
	bucket := strings.ToLower(strings.TrimSpace(in.Bucket))
	if bucket == "" {
		days := (in.To - in.From) / (24 * 60 * 60)
		switch {
		case days <= 31:
			bucket = "day"
		case days <= 180:
			bucket = "week"
		default:
			bucket = "month"
		}
	}
	switch bucket {
	case "day", "week", "month":
	default:
		return nil, errs.New(errs.FieldInvalid, "bucket must be day, week or month", nil)
	}

	buckets := buildAnalyticsBuckets(in.From, in.To, bucket, in.TZOffset)
	snap, err := s.Store.AnalyticsSnapshot(ctx)
	if err != nil {
		return nil, err
	}
	created, err := s.Store.AnalyticsCreated(ctx, in.From, in.To)
	if err != nil {
		return nil, err
	}
	span := in.To - in.From
	prevCreated, err := s.Store.AnalyticsCreated(ctx, in.From-span, in.From)
	if err != nil {
		return nil, err
	}
	rows, total, err := s.Store.ListAuditQuery(ctx, store.AuditQuery{
		Since: in.From, Until: in.To - 1, Limit: 100000, ExcludeWebViews: true,
	})
	if err != nil {
		return nil, err
	}
	prevRows, _, err := s.Store.ListAuditQuery(ctx, store.AuditQuery{
		Since: in.From - span, Until: in.From - 1, Limit: 100000, ExcludeWebViews: true,
	})
	if err != nil {
		return nil, err
	}

	current := analyzeAudit(rows, buckets, true)
	previous := analyzeAudit(prevRows, nil, false)
	series := AnalyticsSeries{Buckets: make([]string, len(buckets))}
	for i, b := range buckets {
		series.Buckets[i] = b.label
	}
	series.Created.Memory = bucketCounts(buckets, created, "memory")
	series.Created.Experience = bucketCounts(buckets, created, "experience")
	series.Created.Source = bucketCounts(buckets, created, "source")
	series.Search.Total = current.searchTotal
	series.Search.ZeroHit = current.searchZero
	series.Search.Uncounted = current.searchNoData
	series.Review.Approved = current.reviewOK
	series.Review.Rejected = current.reviewReject
	series.Gaps.New = current.gapNewBucket
	series.Gaps.Resolved = current.gapResolved
	series.Gaps.Ignored = current.gapIgnored
	series.Gaps.Reopened = current.gapReopened

	summary := AnalyticsSummary{
		ActiveTotal:      snap.ActiveMemory + snap.ActiveExperience + snap.ActiveSource,
		ActiveMemory:     snap.ActiveMemory,
		ActiveExperience: snap.ActiveExperience,
		ActiveSource:     snap.ActiveSource,
		Created:          len(created),
		CreatedDelta:     len(created) - len(prevCreated),
		CreatedPrevious:  len(prevCreated),
		Searches:         current.searches,
		SearchesDelta:    current.searches - previous.searches,
		SearchesPrevious: previous.searches,
		PendingReview:    trustTotal(snap.Trust, "proposed") + trustTotal(snap.Trust, "contested"),
		Reviewed:         current.approved + current.rejected,
		ReviewedDelta:    (current.approved + current.rejected) - (previous.approved + previous.rejected),
		ReviewedPrevious: previous.approved + previous.rejected,
	}
	if current.counted > 0 {
		rate := float64(current.zeroHits) / float64(current.counted)
		hit := 1 - rate
		summary.ZeroHitRate = &rate
		summary.HitRate = &hit
	}
	if current.counted > 0 && previous.counted > 0 {
		delta := float64(current.zeroHits)/float64(current.counted) - float64(previous.zeroHits)/float64(previous.counted)
		hitDelta := -delta
		summary.ZeroHitRateDelta = &delta
		summary.HitRateDelta = &hitDelta
	}
	for _, status := range current.gapState {
		switch status {
		case "resolved":
			summary.ResolvedGaps++
		case "ignored":
			summary.IgnoredGaps++
		default:
			summary.OpenGaps++
		}
	}

	return &AnalyticsResult{
		Schema:  1,
		Range:   AnalyticsRange{From: in.From, To: in.To, Bucket: bucket, TZOffset: in.TZOffset},
		Summary: summary,
		Series:  series,
		Breakdown: AnalyticsBreakdown{
			Trust: snap.Trust,
			Types: snap.Types,
			Tags:  snap.Tags,
		},
		Meta: AnalyticsMeta{
			LegacySearchRows: current.uncounted,
			AuditRows:        len(rows),
			Truncated:        total > len(rows),
		},
	}, nil
}

func trustTotal(counts []store.TrustCount, trust string) int {
	for _, c := range counts {
		if c.Trust == trust {
			return c.Count
		}
	}
	return 0
}

func buildAnalyticsBuckets(from, to int64, bucket string, offsetMinutes int) []analyticsBucket {
	loc := time.FixedZone("client", offsetMinutes*60)
	start := time.Unix(from, 0).In(loc)
	start = time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, loc)
	switch bucket {
	case "week":
		offset := (int(start.Weekday()) + 6) % 7
		start = start.AddDate(0, 0, -offset)
	case "month":
		start = time.Date(start.Year(), start.Month(), 1, 0, 0, 0, 0, loc)
	}
	out := make([]analyticsBucket, 0, 64)
	for start.Unix() < to && len(out) < 400 {
		out = append(out, analyticsBucket{start: start.Unix(), label: start.Format("2006-01-02")})
		switch bucket {
		case "day":
			start = start.AddDate(0, 0, 1)
		case "week":
			start = start.AddDate(0, 0, 7)
		default:
			start = start.AddDate(0, 1, 0)
		}
	}
	return out
}

func bucketIndex(buckets []analyticsBucket, ts int64) int {
	if len(buckets) == 0 {
		return -1
	}
	i := sort.Search(len(buckets), func(i int) bool { return ts < buckets[i].start }) - 1
	if i < 0 {
		return 0
	}
	if i >= len(buckets) {
		return len(buckets) - 1
	}
	return i
}

func bucketCounts(buckets []analyticsBucket, events []store.CreatedEvent, kind string) []int {
	out := make([]int, len(buckets))
	for _, e := range events {
		if e.Kind == kind {
			if i := bucketIndex(buckets, e.TS); i >= 0 {
				out[i]++
			}
		}
	}
	return out
}

func analyzeAudit(rows []store.AuditRow, buckets []analyticsBucket, withSeries bool) auditAnalysis {
	a := auditAnalysis{
		gapState: map[string]string{},
		gapNew:   map[string]bool{},
	}
	if withSeries {
		a.searchTotal = make([]int, len(buckets))
		a.searchZero = make([]int, len(buckets))
		a.searchNoData = make([]int, len(buckets))
		a.reviewOK = make([]int, len(buckets))
		a.reviewReject = make([]int, len(buckets))
		a.gapNewBucket = make([]int, len(buckets))
		a.gapResolved = make([]int, len(buckets))
		a.gapIgnored = make([]int, len(buckets))
		a.gapReopened = make([]int, len(buckets))
	}
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].TS != rows[j].TS {
			return rows[i].TS < rows[j].TS
		}
		return rows[i].ID < rows[j].ID
	})
	for _, row := range rows {
		idx := -1
		if withSeries {
			idx = bucketIndex(buckets, row.TS)
		}
		switch row.Action {
		case "read":
			if row.Surface == "web" || row.Agent == "web" {
				continue
			}
			d, ok := auditdetail.Parse(row.Detail)
			if !ok || d.Kind != auditdetail.KindSearch {
				continue
			}
			a.searches++
			if withSeries {
				a.searchTotal[idx]++
			}
			if d.HasCounts {
				a.counted++
				if d.Matched == 0 {
					a.zeroHits++
					if withSeries {
						a.searchZero[idx]++
					}
				}
			} else {
				a.uncounted++
				if withSeries {
					a.searchNoData[idx]++
				}
			}
			if d.IsMiss() {
				q := strings.TrimSpace(d.Query)
				if q != "" {
					if _, seen := a.gapState[q]; !seen {
						a.gapState[q] = "open"
						a.gapNew[q] = true
						if withSeries {
							a.gapNewBucket[idx]++
						}
					} else if a.gapState[q] != "open" {
						a.gapState[q] = "open"
						if withSeries {
							a.gapReopened[idx]++
						}
					}
				}
			}
		case "verify":
			a.approved++
			if withSeries {
				a.reviewOK[idx]++
			}
		case "reject":
			a.rejected++
			if withSeries {
				a.reviewReject[idx]++
			}
		case "write":
			d, ok := auditdetail.Parse(row.Detail)
			if !ok || d.Kind != auditdetail.KindGap {
				continue
			}
			q := strings.TrimSpace(d.Query)
			if q == "" {
				continue
			}
			switch d.Action {
			case "resolve":
				a.gapState[q] = "resolved"
				if withSeries {
					a.gapResolved[idx]++
				}
			case "ignore":
				a.gapState[q] = "ignored"
				if withSeries {
					a.gapIgnored[idx]++
				}
			case "reopen":
				a.gapState[q] = "open"
				if withSeries {
					a.gapReopened[idx]++
				}
			}
		}
	}
	return a
}
