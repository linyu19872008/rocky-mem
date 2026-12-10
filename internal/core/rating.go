package core

import (
	"context"
	"fmt"
	"math"
	"strings"

	"github.com/linyu19872008/rocky-mem/internal/errs"
	"github.com/linyu19872008/rocky-mem/internal/store"
)

// RateInput is one agent's quality score for an experience.
type RateInput struct {
	UID   string  `json:"uid"`
	Score float64 `json:"score"`
	Note  string  `json:"note,omitempty"`
}

// RateResult is the updated aggregate after a rating.
type RateResult struct {
	UID            string         `json:"uid"`
	Type           string         `json:"type"`
	Score          float64        `json:"score"`
	RatingAvg      float64        `json:"rating_avg"`
	RatingCount    int            `json:"rating_count"`
	RatingSmoothed float64        `json:"rating_smoothed"`
	Receipt        *RatingReceipt `json:"receipt,omitempty"`
}

// RatingReceipt is a short, model-safe summary the agent can surface to the user.
type RatingReceipt struct {
	Kind    string `json:"kind"`
	Summary string `json:"summary"`
	Display string `json:"display"`
}

const (
	ratingPriorMean   = 5.0
	ratingPriorWeight = 3.0
)

func ratingAvg(e store.Experience) float64 {
	if e.RatingCount <= 0 {
		return 0
	}
	return round1(float64(e.RatingSumTenths) / 10 / float64(e.RatingCount))
}

// ratingSmoothed prevents a single 10/10 from outranking many 9/10s when
// ratings are used for ordering. A missing rating stays neutral at 5.0.
func ratingSmoothed(e store.Experience) float64 {
	sum := float64(e.RatingSumTenths) / 10
	return round1((ratingPriorMean*ratingPriorWeight + sum) / (ratingPriorWeight + float64(e.RatingCount)))
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}

// Rate records or updates one agent's 0.0-10.0 score for an experience.
func (s *Service) Rate(ctx context.Context, in RateInput) (*RateResult, error) {
	uid := strings.TrimSpace(in.UID)
	if uid == "" {
		return nil, errs.New(errs.FieldRequired, "uid is required", map[string]any{"field": "uid"})
	}
	if !strings.HasPrefix(uid, "e_") {
		return nil, errs.New(errs.FieldInvalid, "only experience entries can be rated", map[string]any{"field": "uid"})
	}
	if math.IsNaN(in.Score) || math.IsInf(in.Score, 0) || in.Score < 0 || in.Score > 10 {
		return nil, errs.New(errs.FieldInvalid, "score must be between 0 and 10", map[string]any{"field": "score"})
	}
	score := round1(in.Score)
	scoreTenths := int(math.Round(score * 10))

	e, err := s.Store.GetExperienceByUID(ctx, uid)
	if err != nil {
		return nil, err
	}
	if e == nil {
		return nil, errs.New(errs.NotFound, "experience not found", map[string]any{"uid": uid})
	}
	caller := store.CallerFrom(ctx)
	agent := strings.TrimSpace(caller.Agent)
	if agent == "" {
		agent = "unknown"
	}
	actor, _ := s.Store.EnsureLocalUser(ctx)

	var updated store.Experience
	err = s.Store.WithTx(ctx, func(st store.Store) error {
		if _, err := st.UpsertExperienceRating(ctx, store.ExperienceRating{
			ExperienceID: e.ID,
			OwnerUID:     e.UID,
			Agent:        agent,
			ActorID:      &actor,
			ScoreTenths:  scoreTenths,
			Note:         in.Note,
		}); err != nil {
			return err
		}
		next, err := st.GetExperience(ctx, e.ID)
		if err != nil {
			return err
		}
		if next == nil {
			return fmt.Errorf("experience %d disappeared", e.ID)
		}
		updated = *next
		_ = st.InsertAudit(ctx, "write", "experience", &e.ID, e.UID, fmt.Sprintf("rate:%.1f", score))
		return nil
	})
	if err != nil {
		return nil, err
	}
	avg := ratingAvg(updated)
	count := updated.RatingCount
	noun := "ratings"
	if count == 1 {
		noun = "rating"
	}
	receipt := &RatingReceipt{
		Kind:    "rating",
		Summary: fmt.Sprintf("rocky-mem: rated %s %.1f/10 — %d agent %s, average %.1f", updated.UID, score, count, noun, avg),
		Display: fmt.Sprintf("rocky-mem · %s · %.1f/10 · %d %s", updated.UID, score, count, noun),
	}
	return &RateResult{
		UID: updated.UID, Type: "experience", Score: score,
		RatingAvg: avg, RatingCount: count,
		RatingSmoothed: ratingSmoothed(updated), Receipt: receipt,
	}, nil
}
