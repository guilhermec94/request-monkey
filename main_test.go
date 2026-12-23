package main

import "testing"

func TestDefaultAppOptions(t *testing.T) {
	opts := defaultAppOptions(assets)

	if opts.Name != "RequestMonkey" {
		t.Errorf("expected app Name %q, got %q", "RequestMonkey", opts.Name)
	}
	if opts.Description == "" {
		t.Error("expected non-empty app Description")
	}
	if opts.Assets.Handler == nil {
		t.Error("expected non-nil Assets.Handler")
	}
	if len(opts.Services) == 0 {
		t.Error("expected at least one registered service")
	}
}

func TestDefaultWindowOptions(t *testing.T) {
	opts := defaultWindowOptions()

	if opts.Title != "RequestMonkey" {
		t.Errorf("expected window Title %q, got %q", "RequestMonkey", opts.Title)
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
