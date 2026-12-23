//go:build windows

package main

import (
	_ "embed"
	"strconv"
	"sync"
	"syscall"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"github.com/wailsapp/wails/v3/pkg/w32"
)

//go:embed build/windows/icon.ico
var windowsAppIcon []byte

const gclpHIconSm int32 = -34

var (
	iconUser32DLL     = syscall.NewLazyDLL("user32.dll")
	procSetClsLong    = iconUser32DLL.NewProc("SetClassLongW")
	procSetClsLongPtr = iconUser32DLL.NewProc("SetClassLongPtrW")
)

func setClassSmallIcon(hwnd uintptr, icon w32.HICON) {
	proc := procSetClsLongPtr
	if strconv.IntSize == 32 {
		proc = procSetClsLong
	}
	index := gclpHIconSm
	_, _, _ = proc.Call(hwnd, uintptr(index), uintptr(icon))
}

func createWindowIcons(primary, fallback []byte) (w32.HICON, w32.HICON, error) {
	source := primary
	if len(source) == 0 {
		source = fallback
	}

	bigIcon, err := w32.CreateLargeHIconFromImage(source)
	if err != nil && len(fallback) > 0 && &source[0] != &fallback[0] {
		source = fallback
		bigIcon, err = w32.CreateLargeHIconFromImage(source)
	}
	if err != nil {
		return 0, 0, err
	}

	smallIcon, err := w32.CreateSmallHIconFromImage(source)
	if err != nil {
		w32.DestroyIcon(bigIcon)
		return 0, 0, err
	}

	return bigIcon, smallIcon, nil
}

// configureWindowIcon ensures both the large (taskbar / Alt+Tab) and small (title bar)
// icons are explicitly set on the native Windows window and window class.
func configureWindowIcon(win *application.WebviewWindow, fallbackIcon []byte) func() {
	var (
		mu        sync.Mutex
		applied   bool
		bigIcon   w32.HICON
		smallIcon w32.HICON
	)

	apply := func() {
		mu.Lock()
		defer mu.Unlock()
		if applied {
			return
		}

		hwnd := uintptr(win.NativeWindow())
		if hwnd == 0 {
			return
		}

		big, small, err := createWindowIcons(windowsAppIcon, fallbackIcon)
		if err != nil {
			return
		}

		bigIcon = big
		smallIcon = small
		applied = true

		w32.SendMessage(hwnd, w32.WM_SETICON, w32.ICON_BIG, uintptr(bigIcon))
		w32.SendMessage(hwnd, w32.WM_SETICON, w32.ICON_SMALL, uintptr(smallIcon))
		w32.SetApplicationIcon(hwnd, bigIcon)
		setClassSmallIcon(hwnd, smallIcon)
	}

	win.OnWindowEvent(events.Common.WindowShow, func(_ *application.WindowEvent) {
		apply()
	})

	return func() {
		mu.Lock()
		defer mu.Unlock()
		if bigIcon != 0 {
			w32.DestroyIcon(bigIcon)
			bigIcon = 0
		}
		if smallIcon != 0 {
			w32.DestroyIcon(smallIcon)
			smallIcon = 0
		}
	}
}
