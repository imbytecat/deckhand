package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"deckhand/internal/cache"
	"deckhand/internal/fx"
	"deckhand/internal/media"
	"deckhand/internal/server"
	"deckhand/internal/store"
)

var version = "dev"

const usage = `用法：
  deckhand                          启动服务
  deckhand reset-password <邮箱>    生成 1 小时内有效的重置链接
  deckhand make-admin <邮箱>        把账户设为管理员
  deckhand -version                 显示版本
`

func main() {
	showVersion := flag.Bool("version", false, "print the Deckhand version")
	flag.Usage = func() { fmt.Fprint(flag.CommandLine.Output(), usage) }
	flag.Parse()
	if *showVersion {
		fmt.Println("Deckhand", version)
		return
	}
	args := flag.Args()
	if len(args) > 0 && (len(args) != 2 || (args[0] != "reset-password" && args[0] != "make-admin")) {
		flag.Usage()
		os.Exit(2)
	}

	path := os.Getenv("DECKHAND_DB")
	if path == "" {
		path = "data/deckhand.db"
	}
	db, err := store.Open(path)
	if err != nil {
		fatal("open database", err)
	}
	defer db.Close()
	if len(args) == 2 {
		email := strings.ToLower(strings.TrimSpace(args[1]))
		if args[0] == "make-admin" {
			if err := server.MakeAdmin(db, email); err != nil {
				fatal("make admin", err)
			}
			fmt.Printf("%s 已是管理员。\n", email)
			return
		}
		link, err := server.ResetLink(db, email)
		if err != nil {
			fatal("reset password", err)
		}
		fmt.Printf("在浏览器打开下面的链接，为 %s 设置新密码（1 小时内有效，只能使用一次；设置后其他设备会退出登录）：\n%s\n", email, link)
		return
	}
	addr := os.Getenv("DECKHAND_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	// These live next to the database: catalogs fetched from the icon site, so they keep working
	// while that site does not, and the pictures of cards, which the wallets only point at.
	copies := cache.Open(filepath.Join(filepath.Dir(path), "cache"), cache.DefaultMaxBytes)
	faces := media.Open(filepath.Join(filepath.Dir(path), "images"))
	handler := server.New(server.Config{DB: db, Secure: os.Getenv("DECKHAND_SECURE_COOKIE") == "1", Version: version, Cache: copies, Faces: faces})
	httpServer := http.Server{Addr: addr, Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 20 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 90 * time.Second, MaxHeaderBytes: 16384}

	// Finish in-flight requests on SIGINT/SIGTERM before the database closes.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	// Reference rates refresh on their own, so they stay current even when nobody opens the app.
	go fx.New(db).Watch(ctx, time.Hour)
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if err := httpServer.Shutdown(shutdown); err != nil {
			slog.Error("shutdown", "err", err)
		}
	}()
	slog.Info("Deckhand listening", "addr", addr, "version", version)
	if err := httpServer.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		fatal("serve", err)
	}
	slog.Info("Deckhand stopped")
}

func fatal(msg string, err error) {
	slog.Error(msg, "err", err)
	os.Exit(1)
}
