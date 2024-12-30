package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"html/template"
	"log"
	"net/http"
	"time"

	_ "github.com/mattn/go-sqlite3"
)

var db *sql.DB
var tpl *template.Template

type User struct {
	Nickname  string `json:"nickname"`
	Age       int    `json:"age"`
	Gender    string `json:"gender"`
	FirstName string `json:"first_name"`
	LastName  string `json:"last_name"`
	Email     string `json:"email"`
	Password  string `json:"password"`
}

type Post struct {
	Username  string
	Content   string
	Timestamp string
}

type PageData struct {
	Username string
	Posts    []Post
}

type Response struct {
	Status   string `json:"status"`
	Message  string `json:"message"`
	Username string `json:"username,omitempty"`
}

func init() {
	var err error
	db, err = sql.Open("sqlite3", "./forum.db")
	if err != nil {
		log.Fatal(err)
	}

	createUsersTable := `
	CREATE TABLE IF NOT EXISTS users (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		nickname TEXT NOT NULL UNIQUE,
		age INTEGER NOT NULL,
		gender TEXT NOT NULL,
		first_name TEXT NOT NULL,
		last_name TEXT NOT NULL,
		email TEXT NOT NULL UNIQUE,
		password TEXT NOT NULL
	);`
	createPostsTable := `
	CREATE TABLE IF NOT EXISTS posts (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		username TEXT NOT NULL,
		content TEXT NOT NULL,
		timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
	);`
	if _, err = db.Exec(createUsersTable); err != nil {
		log.Fatal(err)
	}
	if _, err = db.Exec(createPostsTable); err != nil {
		log.Fatal(err)
	}

	tpl = template.Must(template.ParseFiles("index.html"))
}

func main() {
	http.HandleFunc("/", homeHandler)
	http.HandleFunc("/signup", signupHandler)
	http.HandleFunc("/signin", signinHandler)
	http.HandleFunc("/signout", signoutHandler)
	http.HandleFunc("/create-post", createPostHandler)

	http.Handle("/static/", http.StripPrefix("/static/", http.FileServer(http.Dir("static"))))

	fmt.Println("Server running on http://localhost:5050")
	log.Fatal(http.ListenAndServe(":5050", nil))
}

func homeHandler(w http.ResponseWriter, r *http.Request) {
	username, _ := getSessionUser(r)

	rows, err := db.Query("SELECT username, content, timestamp FROM posts ORDER BY timestamp DESC")
	if err != nil {
		log.Println("Error fetching posts:", err)
		http.Error(w, "Unable to load posts", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	var posts []Post
	loc, _ := time.LoadLocation("Asia/Jerusalem")
	for rows.Next() {
		var username, content string
		var timestamp time.Time

		err := rows.Scan(&username, &content, &timestamp)
		if err != nil {
			log.Println(err)
			continue
		}

		israelTime := timestamp.In(loc).Format("2006-01-02 15:04:05")

		posts = append(posts, Post{
			Username:  username,
			Content:   content,
			Timestamp: israelTime,
		})
	}

	data := PageData{
		Username: username,
		Posts:    posts,
	}

	tpl.Execute(w, data)
}

func signupHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPost {
		var user User

		if err := json.NewDecoder(r.Body).Decode(&user); err != nil {
			log.Println("Error decoding JSON:", err)
			writeJSONResponse(w, "error", "Invalid request payload", "")
			return
		}

		_, err := db.Exec("INSERT INTO users (nickname, age, gender, first_name, last_name, email, password) VALUES (?, ?, ?, ?, ?, ?, ?)",
			user.Nickname, user.Age, user.Gender, user.FirstName, user.LastName, user.Email, user.Password)
		if err != nil {
			log.Println("Database error:", err)
			writeJSONResponse(w, "error", "Nickname or Email already exists", "")
			return
		}

		http.SetCookie(w, &http.Cookie{
			Name:    "session_user",
			Value:   user.Nickname,
			Expires: time.Now().Add(24 * time.Hour),
			Path:    "/",
		})

		writeJSONResponse(w, "success", "Signup successful", user.Nickname)
	}
}

func signinHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPost {
		var user struct {
			Identifier string `json:"identifier"`
			Password   string `json:"password"`
		}

		if err := json.NewDecoder(r.Body).Decode(&user); err != nil {
			log.Println("Error decoding JSON:", err)
			writeJSONResponse(w, "error", "Invalid request payload", "")
			return
		}

		var nickname string
		var password string
		err := db.QueryRow("SELECT nickname, password FROM users WHERE nickname = ? OR email = ?", user.Identifier, user.Identifier).Scan(&nickname, &password)
		if err != nil || password != user.Password {
			writeJSONResponse(w, "error", "Invalid username/email or password", "")
			return
		}

		http.SetCookie(w, &http.Cookie{
			Name:    "session_user",
			Value:   nickname,
			Expires: time.Now().Add(24 * time.Hour),
			Path:    "/",
		})

		writeJSONResponse(w, "success", "Login successful", nickname)
	}
}

func signoutHandler(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:    "session_user",
		Value:   "",
		Expires: time.Now().Add(-1 * time.Hour),
		Path:    "/",
	})
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

func createPostHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPost {
		username, err := getSessionUser(r)
		if err != nil {
			writeJSONResponse(w, "error", "Unauthorized", "")
			return
		}

		var post struct {
			Content string `json:"content"`
		}

		if err := json.NewDecoder(r.Body).Decode(&post); err != nil {
			writeJSONResponse(w, "error", "Invalid request payload", "")
			return
		}

		_, err = db.Exec("INSERT INTO posts (username, content, timestamp) VALUES (?, ?, ?)", username, post.Content, time.Now().UTC())
		if err != nil {
			writeJSONResponse(w, "error", "Error creating post", "")
			return
		}

		writeJSONResponse(w, "success", "Post created successfully", "")
	}
}

func getSessionUser(r *http.Request) (string, error) {
	cookie, err := r.Cookie("session_user")
	if err != nil || cookie.Value == "" {
		return "", fmt.Errorf("unauthorized")
	}
	return cookie.Value, nil
}

func writeJSONResponse(w http.ResponseWriter, status, message, username string) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(Response{
		Status:   status,
		Message:  message,
		Username: username,
	})
}
