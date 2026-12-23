package main

import (
	"sync/atomic"
	"testing"
	"time"
)

func TestDefaultAppOptions(t *testing.T) {
	opts := defaultAppOptions(assets)

	if opts.Name != "RequestMonkey" {
		t.Errorf("expected app Name %q, got %q", "RequestMonkey", opts.Name)
	}
	if opts.Description == "" {
		t.Error("expected non-empty app Description")
	}
	if len(opts.Icon) == 0 {
		t.Error("expected non-empty embedded app Icon")
	}
	if opts.Assets.Handler == nil {
		t.Error("expected non-nil Assets.Handler")
	}
	if len(opts.Services) < 2 {
		t.Errorf("expected HTTP and Workspace services to be registered, got %d", len(opts.Services))
	}
}

func TestDefaultWindowOptions(t *testing.T) {
	opts := defaultWindowOptions()

	if opts.Title != "Request Monkey" {
		t.Errorf("expected window Title %q, got %q", "Request Monkey", opts.Title)
	}
	if opts.MinWidth <= 0 || opts.MinHeight <= 0 {
		t.Errorf("expected positive minimum dimensions, got %dx%d", opts.MinWidth, opts.MinHeight)
	}
	if opts.Width < opts.MinWidth || opts.Height < opts.MinHeight {
		t.Errorf("expected default size (%dx%d) >= min size (%dx%d)", opts.Width, opts.Height, opts.MinWidth, opts.MinHeight)
	}
	if opts.URL != "/" {
		t.Errorf("expected URL %q, got %q", "/", opts.URL)
	}
}

func TestWindowCloseCoordinator_CompletesOnReady(t *testing.T) {
	var emitCount atomic.Int32
	var closeCount atomic.Int32

	coord := newWindowCloseCoordinator(
		2*time.Second,
		func() { emitCount.Add(1) },
		func() { closeCount.Add(1) },
	)

	// First close attempt cancels and emits flush request.
	if !coord.ShouldCancelClose() {
		t.Fatal("expected first close attempt to be cancelled while flushing")
	}
	if emitCount.Load() != 1 {
		t.Fatalf("expected 1 emit, got %d", emitCount.Load())
	}

	// Second close attempt while flush is pending stays cancelled without re-emitting.
	if !coord.ShouldCancelClose() {
		t.Fatal("expected second close attempt while pending to be cancelled")
	}
	if emitCount.Load() != 1 {
		t.Fatalf("expected emit count to stay 1, got %d", emitCount.Load())
	}

	// Completing allows close and triggers win.Close() once.
	coord.Complete()
	coord.Complete()
	if closeCount.Load() != 1 {
		t.Fatalf("expected close callback once, got %d", closeCount.Load())
	}
	if coord.ShouldCancelClose() {
		t.Fatal("expected subsequent close event after Complete not to be cancelled")
	}
}

func TestWindowCloseCoordinator_FallsBackOnTimeout(t *testing.T) {
	closed := make(chan struct{}, 1)
	coord := newWindowCloseCoordinator(
		30*time.Millisecond,
		func() {},
		func() { closed <- struct{}{} },
	)

	if !coord.ShouldCancelClose() {
		t.Fatal("expected initial close to be cancelled")
	}

	select {
	case <-closed:
	case <-time.After(500 * time.Millisecond):
		t.Fatal("expected close fallback timer to fire")
	}

	if coord.ShouldCancelClose() {
		t.Fatal("expected close to be allowed after timeout fallback")
	}
}
