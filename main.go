package main

import (
	"embed"
	"log"
	"sync"
	"time"

	"github.com/guilhermec94/request-monkey/internal/httpclient"
	"github.com/guilhermec94/request-monkey/services"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

const (
	eventBeforeClose      = "app:before-close"
	eventCloseReady       = "app:close-ready"
	closeFlushMaxDuration = 3 * time.Second
)

//go:embed all:frontend/dist
var assets embed.FS

//go:embed build/appicon.png
var appIcon []byte

type windowCloseCoordinator struct {
	mu        sync.Mutex
	allow     bool
	pending   bool
	timer     *time.Timer
	timeout   time.Duration
	emitFlush func()
	closeWin  func()
}

func newWindowCloseCoordinator(timeout time.Duration, emitFlush func(), closeWin func()) *windowCloseCoordinator {
	return &windowCloseCoordinator{
		timeout:   timeout,
		emitFlush: emitFlush,
		closeWin:  closeWin,
	}
}

// ShouldCancelClose intercepts window close requests so the frontend can flush pending auto-saves.
// Returns true when the close attempt should be cancelled while waiting for flush completion.
func (c *windowCloseCoordinator) ShouldCancelClose() bool {
	c.mu.Lock()
	if c.allow {
		c.mu.Unlock()
		return false
	}
	if c.pending {
		c.mu.Unlock()
		return true
	}
	c.pending = true
	if c.timeout > 0 {
		c.timer = time.AfterFunc(c.timeout, c.Complete)
	}
	emitFlush := c.emitFlush
	c.mu.Unlock()

	if emitFlush != nil {
		emitFlush()
	}
	return true
}

// Complete allows the window to close and invokes the close callback at most once.
func (c *windowCloseCoordinator) Complete() {
	c.mu.Lock()
	if c.allow {
		c.mu.Unlock()
		return
	}
	c.allow = true
	c.pending = false
	if c.timer != nil {
		c.timer.Stop()
		c.timer = nil
	}
	closeWin := c.closeWin
	c.mu.Unlock()

	if closeWin != nil {
		closeWin()
	}
}

func defaultAppOptions(assetsFS embed.FS) application.Options {
	httpClient := httpclient.NewClient(httpclient.DefaultTimeout)
	workspaceService := services.NewWorkspaceService(nil)
	httpService := services.NewHTTPServiceWithWorkspace(httpClient, workspaceService)

	return application.Options{
		Name:        "RequestMonkey",
		Description: "Lightweight, local-first desktop HTTP client",
		Icon:        appIcon,
		Services: []application.Service{
			application.NewService(httpService),
			application.NewService(workspaceService),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assetsFS),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
	}
}

func defaultWindowOptions() application.WebviewWindowOptions {
	return application.WebviewWindowOptions{
		Title:            "Request Monkey",
		Width:            1200,
		Height:           800,
		MinWidth:         900,
		MinHeight:        600,
		BackgroundColour: application.NewRGB(15, 23, 42),
		URL:              "/",
	}
}

func main() {
	app := application.New(defaultAppOptions(assets))
	win := app.Window.NewWithOptions(defaultWindowOptions())
	cleanupWindowIcons := configureWindowIcon(win, appIcon)
	defer cleanupWindowIcons()

	closeCoord := newWindowCloseCoordinator(
		closeFlushMaxDuration,
		func() {
			app.Event.Emit(eventBeforeClose)
		},
		func() {
			win.Close()
		},
	)
	app.Event.On(eventCloseReady, func(_ *application.CustomEvent) {
		closeCoord.Complete()
	})
	win.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		if closeCoord.ShouldCancelClose() {
			event.Cancel()
		}
	})

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
