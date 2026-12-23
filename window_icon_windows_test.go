//go:build windows

package main

import (
	"testing"

	"github.com/wailsapp/wails/v3/pkg/w32"
)

func TestCreateWindowIcons_WindowsICO(t *testing.T) {
	if len(windowsAppIcon) == 0 {
		t.Fatal("expected embedded build/windows/icon.ico bytes")
	}

	bigIcon, smallIcon, err := createWindowIcons(windowsAppIcon, appIcon)
	if err != nil {
		t.Fatalf("createWindowIcons failed: %v", err)
	}
	defer func() {
		if bigIcon != 0 {
			w32.DestroyIcon(bigIcon)
		}
		if smallIcon != 0 {
			w32.DestroyIcon(smallIcon)
		}
	}()

	if bigIcon == 0 {
		t.Error("expected non-zero large HICON")
	}
	if smallIcon == 0 {
		t.Error("expected non-zero small HICON")
	}
}

func TestCreateWindowIcons_PNGFallback(t *testing.T) {
	if len(appIcon) == 0 {
		t.Fatal("expected embedded build/appicon.png bytes")
	}

	bigIcon, smallIcon, err := createWindowIcons(nil, appIcon)
	if err != nil {
		t.Fatalf("createWindowIcons fallback failed: %v", err)
	}
	defer func() {
		if bigIcon != 0 {
			w32.DestroyIcon(bigIcon)
		}
		if smallIcon != 0 {
			w32.DestroyIcon(smallIcon)
		}
	}()

	if bigIcon == 0 {
		t.Error("expected non-zero large HICON from PNG fallback")
	}
	if smallIcon == 0 {
		t.Error("expected non-zero small HICON from PNG fallback")
	}
}
