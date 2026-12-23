package httpclient

import (
	"fmt"
	"regexp"
	"strconv"
	"testing"
	"time"
)

var (
	uuidV4Pattern       = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
	isoTimestampPattern = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$`)
)

func TestDefaultDynamicVariableResolver_Formats(t *testing.T) {
	resolve := DefaultDynamicVariableResolver()

	t.Run("$uuid generates valid lowercase RFC 4122 v4 UUIDs", func(t *testing.T) {
		val, ok := resolve(DynamicVarUUID)
		if !ok {
			t.Fatal("expected $uuid to resolve")
		}
		if !uuidV4Pattern.MatchString(val) {
			t.Errorf("expected RFC 4122 v4 UUID, got %q", val)
		}
	})

	t.Run("$timestamp generates current Unix seconds", func(t *testing.T) {
		before := time.Now().UTC().Unix()
		val, ok := resolve(DynamicVarTimestamp)
		after := time.Now().UTC().Unix()
		if !ok {
			t.Fatal("expected $timestamp to resolve")
		}

		parsed, err := strconv.ParseInt(val, 10, 64)
		if err != nil {
			t.Fatalf("expected integer Unix timestamp, got %q: %v", val, err)
		}
		if parsed < before || parsed > after {
			t.Errorf("timestamp %d outside expected range [%d, %d]", parsed, before, after)
		}
	})

	t.Run("$isoTimestamp generates current UTC ISO-8601 timestamp with milliseconds", func(t *testing.T) {
		before := time.Now().UTC().Truncate(time.Millisecond)
		val, ok := resolve(DynamicVarISOTimestamp)
		after := time.Now().UTC().Add(time.Millisecond)
		if !ok {
			t.Fatal("expected $isoTimestamp to resolve")
		}
		if !isoTimestampPattern.MatchString(val) {
			t.Errorf("expected ISO-8601 UTC millisecond format, got %q", val)
		}

		parsed, err := time.Parse(time.RFC3339Nano, val)
		if err != nil {
			t.Fatalf("failed to parse $isoTimestamp %q as RFC3339Nano: %v", val, err)
		}
		if parsed.Before(before) || parsed.After(after) {
			t.Errorf("parsed timestamp %v outside expected range [%v, %v]", parsed, before, after)
		}
	})

	t.Run("$randomInt generates integers in [0, 1000]", func(t *testing.T) {
		for i := 0; i < 50; i++ {
			val, ok := resolve(DynamicVarRandomInt)
			if !ok {
				t.Fatal("expected $randomInt to resolve")
			}
			n, err := strconv.Atoi(val)
			if err != nil {
				t.Fatalf("expected integer string, got %q: %v", val, err)
			}
			if n < 0 || n > randomIntMax {
				t.Errorf("$randomInt value %d out of range [0, %d]", n, randomIntMax)
			}
		}
	})

	t.Run("unknown and wrong-case dynamic names do not resolve", func(t *testing.T) {
		for _, name := range []string{"$unknown", "$UUID", "$TIMESTAMP", "$isotimestamp", "$randomint", ""} {
			if val, ok := resolve(name); ok {
				t.Errorf("expected %q to remain unresolved, got %q", name, val)
			}
		}
	})
}

func TestDefaultDynamicVariableResolver_FreshValuesAcrossCalls(t *testing.T) {
	resolve := DefaultDynamicVariableResolver()

	seenUUIDs := make(map[string]struct{}, 20)
	for i := 0; i < 20; i++ {
		val, ok := resolve(DynamicVarUUID)
		if !ok {
			t.Fatal("expected $uuid to resolve")
		}
		if _, dup := seenUUIDs[val]; dup {
			t.Fatalf("expected fresh UUID on every call, got duplicate %q", val)
		}
		seenUUIDs[val] = struct{}{}
	}

	seenInts := make(map[string]struct{})
	for i := 0; i < 50; i++ {
		val, ok := resolve(DynamicVarRandomInt)
		if !ok {
			t.Fatal("expected $randomInt to resolve")
		}
		seenInts[val] = struct{}{}
	}
	if len(seenInts) < 2 {
		t.Errorf("expected $randomInt to vary across calls, only saw %v", seenInts)
	}
}

func TestNewDynamicVariableResolver_DeterministicFreshValues(t *testing.T) {
	// Start with a non-UTC timezone to verify UTC conversion for both timestamp formats.
	tz := time.FixedZone("UTC-3", -3*60*60)
	currentTime := time.Date(2026, time.December, 23, 13, 25, 22, 50_000_000, tz) // 16:25:22.050Z
	uuidSeq := 0
	intSeq := 41

	resolve := NewDynamicVariableResolver(DynamicVarConfig{
		Now: func() time.Time { return currentTime },
		NewUUID: func() string {
			uuidSeq++
			return fmt.Sprintf("00000000-0000-4000-8000-%012d", uuidSeq)
		},
		RandomInt: func(maxInclusive int) int {
			if maxInclusive != 1000 {
				t.Errorf("expected maxInclusive 1000, got %d", maxInclusive)
			}
			intSeq++
			return intSeq
		},
	})

	req := Request{
		Method: "POST",
		URL:    "https://api.example.com/events/{{$uuid}}",
		Headers: []KeyValue{
			{Key: "X-Timestamp", Value: "{{$timestamp}}", Enabled: true},
			{Key: "X-ISO", Value: "{{$isoTimestamp}}", Enabled: true},
			{Key: "X-Rand", Value: "{{$randomInt}}", Enabled: true},
		},
	}

	first, unresolved1 := InterpolateRequestWithResolver(req, resolve)
	if len(unresolved1) != 0 {
		t.Fatalf("expected no unresolved variables, got %v", unresolved1)
	}
	if first.URL != "https://api.example.com/events/00000000-0000-4000-8000-000000000001" {
		t.Errorf("unexpected first URL: %q", first.URL)
	}
	if first.Headers[0].Value != strconv.FormatInt(currentTime.UTC().Unix(), 10) {
		t.Errorf("unexpected first $timestamp: %q", first.Headers[0].Value)
	}
	if first.Headers[1].Value != "2026-12-23T16:25:22.050Z" {
		t.Errorf("unexpected first $isoTimestamp: %q", first.Headers[1].Value)
	}
	if first.Headers[2].Value != "42" {
		t.Errorf("unexpected first $randomInt: %q", first.Headers[2].Value)
	}

	// Advance clock and execute again to verify fresh values on the next send.
	currentTime = currentTime.Add(2500 * time.Millisecond)

	second, unresolved2 := InterpolateRequestWithResolver(req, resolve)
	if len(unresolved2) != 0 {
		t.Fatalf("expected no unresolved variables, got %v", unresolved2)
	}
	if second.URL == first.URL {
		t.Errorf("expected fresh $uuid on second execution, got %q", second.URL)
	}
	if second.Headers[0].Value == first.Headers[0].Value {
		t.Errorf("expected fresh $timestamp on second execution, got %q", second.Headers[0].Value)
	}
	if second.Headers[1].Value != "2026-12-23T16:25:24.550Z" {
		t.Errorf("unexpected second $isoTimestamp: %q", second.Headers[1].Value)
	}
	if second.Headers[2].Value != "43" {
		t.Errorf("unexpected second $randomInt: %q", second.Headers[2].Value)
	}
}
