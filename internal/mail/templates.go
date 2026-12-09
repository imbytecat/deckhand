package mail

import (
	"fmt"
	"html"
	"strings"
)

// layout wraps a short message in a plain, client-safe HTML template.
func layout(lines []string, link, label string) string {
	var b strings.Builder
	b.WriteString(`<div style="font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#18181b;line-height:1.6">`)
	b.WriteString(`<p style="font-weight:600;font-size:16px">Deckhand 卡组</p>`)
	for _, l := range lines {
		b.WriteString("<p>" + html.EscapeString(l) + "</p>")
	}
	if link != "" {
		fmt.Fprintf(&b, `<p><a href="%s" style="display:inline-block;background:#18181b;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px">%s</a></p>`, html.EscapeString(link), html.EscapeString(label))
		fmt.Fprintf(&b, `<p style="font-size:12px;color:#71717a">如果按钮无法点击，请复制链接到浏览器打开：<br>%s</p>`, html.EscapeString(link))
	}
	b.WriteString(`</div>`)
	return b.String()
}

func ResetEmail(siteURL, to, token, valid string) Message {
	link := siteURL + "/reset/" + token
	lines := []string{"你好，", "有人请求重置你在 Deckhand 的登录密码。点击下面的链接设置新密码，链接 " + valid + "内有效，只能使用一次。", "如果不是你本人操作，忽略这封邮件即可，密码不会改变。"}
	return Message{To: to, Subject: "重置你的 Deckhand 密码", Text: strings.Join(lines, "\n\n") + "\n\n" + link + "\n", HTML: layout(lines, link, "设置新密码")}
}

func WelcomeEmail(siteURL, to, admin, token string) Message {
	link := siteURL + "/reset/" + token
	lines := []string{"你好，", admin + " 为你在 Deckhand 创建了账户，登录邮箱是 " + to + "。", "点击下面的链接设置密码，链接 3 天内有效，只能使用一次。过期的话，在登录页点「忘记密码？」重新获取。", "如果你不认识 " + admin + "，或不需要这个账户，忽略这封邮件即可。"}
	return Message{To: to, Subject: "你的 Deckhand 账户已创建", Text: strings.Join(lines, "\n\n") + "\n\n" + link + "\n", HTML: layout(lines, link, "设置密码")}
}

func InviteEmail(siteURL, to, owner, token string) Message {
	link := siteURL + "/invite/" + token
	lines := []string{"你好，", owner + " 在 Deckhand 邀请你查看 TA 记给你的分账。", "打开下面的链接，登录或注册后接受邀请，就能查看 TA 划给你的消费、你的还款和待还金额。链接 7 天内有效，只能使用一次。", "如果你不认识 TA，或不想查看，忽略这封邮件即可，不会有任何改动。"}
	return Message{To: to, Subject: owner + " 邀请你查看分账", Text: strings.Join(lines, "\n\n") + "\n\n" + link + "\n", HTML: layout(lines, link, "查看邀请")}
}

func TestEmail(to string) Message {
	lines := []string{"这是一封测试邮件。", "能收到它，说明 Deckhand 的邮件设置可以正常发信，找回密码和分账邀请都会通过这个渠道发送。"}
	return Message{To: to, Subject: "Deckhand 测试邮件", Text: strings.Join(lines, "\n\n") + "\n", HTML: layout(lines, "", "")}
}
