package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"html/template"
	"log"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	_ "github.com/mattn/go-sqlite3"
)

var tpl *template.Template
var (
	db       *sql.DB
	clients  = make(map[int]*websocket.Conn) // Map userID to WebSocket connection
	upgrader = websocket.Upgrader{
		ReadBufferSize:  1024,
		WriteBufferSize: 1024,
		CheckOrigin:     func(r *http.Request) bool { return true },
	}

	mu sync.Mutex // Mutex for thread-safe access to clients map
)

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
	ID        int
	Username  string
	Content   string
	Category  string
	Timestamp string
	Comments  []Comment
	LikeCount int
	UserLiked bool
	IsOwner   bool
}

type Comment struct {
	ID        int
	Content   string
	CreatedAt string
	Username  string
	LikeCount int
	UserLiked bool
	IsOwner   bool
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

	// Initialize tables
	initTables := []string{
		`CREATE TABLE IF NOT EXISTS users (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			nickname TEXT NOT NULL UNIQUE,
			age INTEGER NOT NULL,
			gender TEXT NOT NULL,
			first_name TEXT NOT NULL,
			last_name TEXT NOT NULL,
			email TEXT NOT NULL UNIQUE,
			password TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS posts (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			username TEXT NOT NULL,
			content TEXT NOT NULL,
			category TEXT NOT NULL,
			timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
		);`,
		`CREATE TABLE IF NOT EXISTS post_likes (
			user_id INTEGER NOT NULL,
			post_id INTEGER NOT NULL,
			PRIMARY KEY (user_id, post_id)
		);`,
		`CREATE TABLE IF NOT EXISTS comments (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			post_id INTEGER NOT NULL,
			user_id INTEGER NOT NULL,
			content TEXT NOT NULL,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP
		);`,
		`CREATE TABLE IF NOT EXISTS comment_likes (
			user_id INTEGER NOT NULL,
			comment_id INTEGER NOT NULL,
			PRIMARY KEY (user_id, comment_id)
		);`,
		`CREATE TABLE IF NOT EXISTS messages (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			sender_id INTEGER NOT NULL,
			receiver_id INTEGER NOT NULL,
			content TEXT NOT NULL,
			timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
			is_read BOOLEAN DEFAULT FALSE
		);`,
	}

	for _, query := range initTables {
		if _, err := db.Exec(query); err != nil {
			log.Fatal(err)
		}
	}

	tpl = template.Must(template.ParseFiles("index.html"))
}

func main() {
	http.HandleFunc("/", homeHandler)
	http.HandleFunc("/signup", signupHandler)
	http.HandleFunc("/signin", signinHandler)
	http.HandleFunc("/signout", signoutHandler)
	http.HandleFunc("/create-post", createPostHandler)
	http.HandleFunc("/delete-post", deletePost)
	http.HandleFunc("/like-post", likePost)
	http.HandleFunc("/create-comment", createComment)
	http.HandleFunc("/delete-comment", deleteComment)
	http.HandleFunc("/like-comment", likeComment)
	http.HandleFunc("/fetch-users", fetchUsersExceptCurrentHandler)
	http.HandleFunc("/mark-messages-read", MarkMessagesRead)
	http.HandleFunc("/fetch-chat", fetchChatHandler)

	//http.HandleFunc("/online-users", onlineUsersHandler)
	http.HandleFunc("/ws", websocketHandler)

	http.Handle("/static/", http.StripPrefix("/static/", http.FileServer(http.Dir("static"))))

	fmt.Println("Server running on http://localhost:5050")
	log.Fatal(http.ListenAndServe(":8080", nil))
}

// Handlers

func homeHandler(w http.ResponseWriter, r *http.Request) {
	username, _ := getSessionUser(r)

	// Get the category from the query parameter (if provided)
	category := r.URL.Query().Get("category")

	// Build the query dynamically
	var rows *sql.Rows
	var err error
	if category == "" || category == "all" {
		rows, err = db.Query("SELECT id, username, content, category, timestamp FROM posts ORDER BY timestamp DESC")
	} else {
		rows, err = db.Query("SELECT id, username, content, category, timestamp FROM posts WHERE category = ? ORDER BY timestamp DESC", category)
	}

	if err != nil {
		http.Error(w, "Unable to load posts", http.StatusInternalServerError)
		return
	}
	defer rows.Close()
	location, _ := time.LoadLocation("Asia/Jerusalem")

	var posts []Post
	for rows.Next() {
		var post Post
		var timestamp time.Time
		if err := rows.Scan(&post.ID, &post.Username, &post.Content, &post.Category, &timestamp); err != nil {
			continue
		}
		post.Timestamp = timestamp.In(location).Format("2006-01-02 15:04:05")
		post.IsOwner = (post.Username == username) // Set IsOwner flag

		// Fetch comments for the post
		comments, err := fetchComments(post.ID, username)
		if err != nil {
			log.Println("Error fetching comments for post:", err)
			continue
		}
		post.Comments = comments

		// Count likes and check if the user liked the post
		db.QueryRow("SELECT COUNT(*) FROM post_likes WHERE post_id = ?", post.ID).Scan(&post.LikeCount)
		var userLiked bool
		db.QueryRow("SELECT EXISTS(SELECT 1 FROM post_likes WHERE user_id = (SELECT id FROM users WHERE nickname = ?) AND post_id = ?)", username, post.ID).Scan(&userLiked)
		post.UserLiked = userLiked

		posts = append(posts, post)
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
			writeJSONResponse(w, "error", "Invalid request payload", "")
			return
		}

		_, err := db.Exec("INSERT INTO users (nickname, age, gender, first_name, last_name, email, password) VALUES (?, ?, ?, ?, ?, ?, ?)",
			user.Nickname, user.Age, user.Gender, user.FirstName, user.LastName, user.Email, user.Password)
		if err != nil {
			writeJSONResponse(w, "error", "Nickname or Email already exists", "")
			return
		}
		var userID int
		err = db.QueryRow("SELECT id FROM users WHERE nickname = ?", user.Nickname).Scan(&userID)
		if err != nil {
			writeJSONResponse(w, "error", "Failed to retrieve user ID", "")
			return
		}

		// Set cookies for the session
		http.SetCookie(w, &http.Cookie{
			Name:    "session_user",
			Value:   user.Nickname,
			Expires: time.Now().Add(1 * time.Hour),
			Path:    "/",
		})

		http.SetCookie(w, &http.Cookie{
			Name:    "user_id",
			Value:   strconv.Itoa(userID), // Convert the user ID to a string
			Expires: time.Now().Add(1 * time.Hour),
			Path:    "/",
		})

		log.Printf("Sign-In successful for user ID=%d\n", userID)

		// Respond with JSON success message
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"status":  "success",
			"user_id": userID,
			"message": "Login successful",
		})
	}
}

func signinHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Invalid method", http.StatusMethodNotAllowed)
		return
	}

	var user struct {
		Identifier string `json:"identifier"`
		Password   string `json:"password"`
	}

	// Decode the request payload
	if err := json.NewDecoder(r.Body).Decode(&user); err != nil {
		log.Printf("Error decoding request payload: %v\n", err)
		writeJSONResponse(w, "error", "Invalid request payload", "")
		return
	}

	log.Printf("Sign-In attempt: Identifier=%s\n", user.Identifier)

	// Query the database for user details
	var userID int
	var nickname, storedPassword string
	err := db.QueryRow(
		"SELECT id, nickname, password FROM users WHERE nickname = ? OR email = ?",
		user.Identifier, user.Identifier,
	).Scan(&userID, &nickname, &storedPassword)

	if err != nil {
		log.Printf("Error querying user: %v\n", err)
		writeJSONResponse(w, "error", "Invalid username/email or password", "")
		return
	}

	log.Printf("User found: ID=%d, Nickname=%s\n", userID, nickname)

	// Compare passwords (assuming plain-text passwords)
	if storedPassword != user.Password {
		log.Printf("Password mismatch for user ID=%d\n", userID)
		writeJSONResponse(w, "error", "Invalid username/email or password", "")
		return
	}

	// Set cookies for the session
	http.SetCookie(w, &http.Cookie{
		Name:    "session_user",
		Value:   nickname,
		Expires: time.Now().Add(1 * time.Hour),
		Path:    "/",
	})

	http.SetCookie(w, &http.Cookie{
		Name:    "user_id",
		Value:   strconv.Itoa(userID), // Convert the user ID to a string
		Expires: time.Now().Add(1 * time.Hour),
		Path:    "/",
	})

	log.Printf("Sign-In successful for user ID=%d\n", userID)

	// Respond with JSON success message
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"status":  "success",
		"user_id": userID,
		"message": "Login successful",
	})
}

func signoutHandler(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:    "session_user",
		Value:   "",
		Expires: time.Now().Add(-1 * time.Hour),
		Path:    "/",
	})

	http.SetCookie(w, &http.Cookie{
		Name:    "user_id",
		Value:   "",
		Expires: time.Now().Add(-1 * time.Hour),
		Path:    "/",
	})
	log.Print("Sign-In successful for user ID=\n")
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
			Content  string `json:"content"`
			Category string `json:"category"`
		}

		if err := json.NewDecoder(r.Body).Decode(&post); err != nil {
			writeJSONResponse(w, "error", "Invalid request payload", "")
			return
		}

		_, err = db.Exec("INSERT INTO posts (username, content, category, timestamp) VALUES (?, ?, ?, ?)",
			username, post.Content, post.Category, time.Now().UTC())
		if err != nil {
			writeJSONResponse(w, "error", "Error creating post", "")
			return
		}

		writeJSONResponse(w, "success", "Post created successfully", "")
	}
}

func deletePost(w http.ResponseWriter, r *http.Request) {
	postID := r.URL.Query().Get("post_id")
	username, _ := getSessionUser(r)

	var postOwner string
	err := db.QueryRow("SELECT username FROM posts WHERE id = ?", postID).Scan(&postOwner)
	if err != nil {
		http.Error(w, "Post not found", http.StatusNotFound)
		return
	}

	if postOwner != username {
		http.Error(w, "Unauthorized", http.StatusForbidden)
		return
	}

	_, err = db.Exec("DELETE FROM posts WHERE id = ?", postID)
	if err != nil {
		http.Error(w, "Error deleting post", http.StatusInternalServerError)
		return
	}

	json.NewEncoder(w).Encode(Response{Status: "success", Message: "Post deleted successfully"})
}

func likePost(w http.ResponseWriter, r *http.Request) {
	postID := r.URL.Query().Get("post_id")
	username, _ := getSessionUser(r)

	var userID int
	db.QueryRow("SELECT id FROM users WHERE nickname = ?", username).Scan(&userID)

	var likeExists bool
	db.QueryRow("SELECT EXISTS(SELECT 1 FROM post_likes WHERE user_id = ? AND post_id = ?)", userID, postID).Scan(&likeExists)

	if likeExists {
		db.Exec("DELETE FROM post_likes WHERE user_id = ? AND post_id = ?", userID, postID)
	} else {
		db.Exec("INSERT INTO post_likes (user_id, post_id) VALUES (?, ?)", userID, postID)
	}

	json.NewEncoder(w).Encode(Response{Status: "success", Message: "Post like updated"})
}

func createComment(w http.ResponseWriter, r *http.Request) {
	postID := r.FormValue("post_id")
	content := r.FormValue("content")
	username, _ := getSessionUser(r)

	var userID int
	db.QueryRow("SELECT id FROM users WHERE nickname = ?", username).Scan(&userID)

	if _, err := db.Exec("INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)", postID, userID, content); err != nil {
		http.Error(w, "Error creating comment", http.StatusInternalServerError)
		return
	}

	json.NewEncoder(w).Encode(Response{Status: "success", Message: "Comment added successfully"})
}

func fetchComments(postID int, username string) ([]Comment, error) {
	rows, err := db.Query(
		`SELECT c.id, c.content, c.created_at, u.nickname,
               (SELECT COUNT(*) FROM comment_likes WHERE comment_id = c.id) AS like_count,
               EXISTS(SELECT 1 FROM comment_likes WHERE user_id = (SELECT id FROM users WHERE nickname = ?) AND comment_id = c.id) AS user_liked,
               (c.user_id = (SELECT id FROM users WHERE nickname = ?)) AS is_owner
        FROM comments c
        JOIN users u ON c.user_id = u.id
        WHERE c.post_id = ?
        ORDER BY c.created_at ASC
    `, username, username, postID)

	if err != nil {
		return nil, err
	}
	defer rows.Close()
	location, _ := time.LoadLocation("Asia/Jerusalem")
	var comments []Comment
	for rows.Next() {
		var comment Comment
		var timestamp time.Time
		var isOwner bool

		if err := rows.Scan(&comment.ID, &comment.Content, &timestamp, &comment.Username, &comment.LikeCount, &comment.UserLiked, &isOwner); err != nil {
			return nil, err
		}
		comment.CreatedAt = timestamp.In(location).Format("2006-01-02 15:04:05")
		comment.IsOwner = isOwner
		comments = append(comments, comment)
	}

	return comments, nil
}

func deleteComment(w http.ResponseWriter, r *http.Request) {
	commentID := r.URL.Query().Get("comment_id")
	username, _ := getSessionUser(r)

	var commentOwner string
	err := db.QueryRow("SELECT u.nickname FROM comments c JOIN users u ON c.user_id = u.id WHERE c.id = ?", commentID).Scan(&commentOwner)
	if err != nil {
		http.Error(w, "Comment not found", http.StatusNotFound)
		return
	}

	if commentOwner != username {
		http.Error(w, "Unauthorized", http.StatusForbidden)
		return
	}

	_, err = db.Exec("DELETE FROM comments WHERE id = ?", commentID)
	if err != nil {
		http.Error(w, "Error deleting comment", http.StatusInternalServerError)
		return
	}

	json.NewEncoder(w).Encode(Response{Status: "success", Message: "Comment deleted successfully"})
}

func likeComment(w http.ResponseWriter, r *http.Request) {
	commentID := r.URL.Query().Get("comment_id")
	username, _ := getSessionUser(r)

	var userID int
	db.QueryRow("SELECT id FROM users WHERE nickname = ?", username).Scan(&userID)

	var likeExists bool
	db.QueryRow("SELECT EXISTS(SELECT 1 FROM comment_likes WHERE user_id = ? AND comment_id = ?)", userID, commentID).Scan(&likeExists)

	if likeExists {
		db.Exec("DELETE FROM comment_likes WHERE user_id = ? AND comment_id = ?", userID, commentID)
	} else {
		db.Exec("INSERT INTO comment_likes (user_id, comment_id) VALUES (?, ?)", userID, commentID)
	}

	json.NewEncoder(w).Encode(Response{Status: "success", Message: "Comment like updated"})
}

// Helpers

func getSessionUser(r *http.Request) (string, error) {
	cookie, err := r.Cookie("session_user")
	if err != nil || cookie.Value == "" {
		log.Println("getSessionUser: No valid session cookie found") // Debug log
		return "", fmt.Errorf("unauthorized")
	}
	log.Printf("getSessionUser: Found user %s", cookie.Value) // Debug log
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

// Fetch all users except the current user
func fetchUsersExceptCurrentHandler(w http.ResponseWriter, r *http.Request) {
	username, err := getSessionUser(r)
	if err != nil {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	var userID int
	err = db.QueryRow("SELECT id FROM users WHERE nickname = ?", username).Scan(&userID)
	if err != nil {
		writeJSONResponse(w, "error", "Failed to retrieve user ID", "")
		return
	}
	query := `
    SELECT 
        m.sender_id, 
        m.receiver_id, 
        MAX(m.timestamp) AS last_message_timestamp
    FROM 
        messages m
    WHERE 
        m.sender_id = ? OR m.receiver_id = ?
    GROUP BY 
        m.sender_id, 
        m.receiver_id
    ORDER BY 
        last_message_timestamp DESC;
`
	rows1, err := db.Query(query, userID, userID)
	if err != nil {
		http.Error(w, "Error fetching recent messages", http.StatusInternalServerError)
		log.Println("Query error:", err)
		return
	}
	defer rows1.Close()
	IsIncluded := make(map[int]bool)
	//var IdsInOreder []int
	var users []map[string]interface{}
	for rows1.Next() {
		var count int
		var senderId, receiverId int
		var lastMessageTimestamp sql.NullString
		if err := rows1.Scan(&senderId, &receiverId, &lastMessageTimestamp); err != nil {
			log.Println("Row scan error:", err)
			continue
		}
		var otherOne int
		var firstName string
		var lastName string
		if senderId == userID {
			otherOne = receiverId
			count = 0
		} else if receiverId == userID {
			otherOne = senderId
			count = UnReadMessCounts(userID, otherOne)
		} else {
			continue
		}
		if !IsIncluded[otherOne] {
			err = db.QueryRow("SELECT first_name, last_name FROM users WHERE id = ?", otherOne).Scan(&firstName, &lastName)
			if err != nil {
				writeJSONResponse(w, "error", "Failed to retrieve user ID", "")
				return
			}
			var status string
			_, isOnline := clients[otherOne]
			if isOnline {
				status = "(Online)"
			}
			users = append(users, map[string]interface{}{
				"user_id":    otherOne,
				"full_name":  fmt.Sprintf("%s %s %s", firstName, lastName, status),
				"unread_mes": count,
				"owner_id":   userID,
			})
			IsIncluded[otherOne] = true
		}
	}
	log.Println(users)
	rows, err := db.Query(`
		SELECT id, first_name, last_name
		FROM users
		WHERE nickname != ?
		ORDER BY first_name ASC, last_name ASC;
	`, username)
	if err != nil {
		http.Error(w, "Error fetching users", http.StatusInternalServerError)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var userid int
		var firstName, lastName string
		if err := rows.Scan(&userid, &firstName, &lastName); err != nil {
			continue
		}
		if !IsIncluded[userid] {
			var status string
			_, isOnline := clients[userid]
			if isOnline {
				status = "(Online)"
			}
			users = append(users, map[string]interface{}{
				"user_id":    userid,
				"full_name":  fmt.Sprintf("%s %s %s", firstName, lastName, status),
				"unread_mes": 0,
				"owner_id":   userID,
			})
		}
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(users)
	// tpl.Execute(w, data)
}

func websocketHandler(w http.ResponseWriter, r *http.Request) {
	userIDStr := r.URL.Query().Get("user_id")
	userID, err := strconv.Atoi(userIDStr)
	if err != nil || userID <= 0 {
		http.Error(w, "Invalid user ID", http.StatusBadRequest)
		return
	}

	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		http.Error(w, "Could not open WebSocket connection", http.StatusBadRequest)
		return
	}

	mu.Lock()
	clients[userID] = conn
	mu.Unlock()

	defer func() {
		mu.Lock()
		delete(clients, userID)
		mu.Unlock()
		conn.Close()
	}()

	for {
		var msg struct {
			ReceiverID int    `json:"receiver_id"`
			Content    string `json:"content"`
		}

		if err := conn.ReadJSON(&msg); err != nil {
			return
		}

		// Save the message in the database
		_, err := db.Exec("INSERT INTO messages (sender_id, receiver_id, content) VALUES (?, ?, ?)", userID, msg.ReceiverID, msg.Content)
		if err != nil {
			log.Printf("Error saving message: %v", err)
			continue
		}

		// Forward the message to the receiver if they're connected
		if receiverConn, ok := clients[msg.ReceiverID]; ok {
			err := receiverConn.WriteJSON(map[string]interface{}{
				"sender_id": userID,
				"content":   msg.Content,
				"timestamp": time.Now().Format("2006-01-02 15:04:05"),
			})
			if err != nil {
				log.Printf("Error sending message to receiver: %v", err)
			}
		}
	}
}

func fetchChatHandler(w http.ResponseWriter, r *http.Request) {
	senderID := r.URL.Query().Get("sender_id")
	receiverID := r.URL.Query().Get("receiver_id")

	if senderID == "" || receiverID == "" {
		http.Error(w, "Missing sender_id or receiver_id", http.StatusBadRequest)
		return
	}

	rows, err := db.Query(`
        SELECT sender_id, receiver_id, content, timestamp, is_read
        FROM messages
        WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
        ORDER BY timestamp ASC
    `, senderID, receiverID, receiverID, senderID)

	if err != nil {
		http.Error(w, "Error fetching messages", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	location, err := time.LoadLocation("Asia/Jerusalem")
	if err != nil {
		http.Error(w, "Error loading timezone", http.StatusInternalServerError)
		return
	}

	var messages []map[string]interface{}
	for rows.Next() {
		var senderID, receiverID int
		var content string
		var timestamp time.Time
		var is_read bool

		if err := rows.Scan(&senderID, &receiverID, &content, &timestamp, &is_read); err != nil {
			http.Error(w, "Error scanning messages", http.StatusInternalServerError)
			return
		}

		// Convert timestamp to Israel time
		israelTime := timestamp.In(location).Format("2006-01-02 15:04")

		messages = append(messages, map[string]interface{}{
			"sender_id":   senderID,
			"receiver_id": receiverID,
			"content":     content,
			"timestamp":   israelTime,
			"is_read":     is_read,
		})
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(messages)
}

func UnReadMessCounts(ownerID, otherID int) int {
	query := `
    SELECT COUNT(*)
    FROM messages
    WHERE sender_id = ? AND receiver_id = ? AND is_read = 0;
    `

	var count int
	err := db.QueryRow(query, otherID, ownerID).Scan(&count)
	if err != nil {
		log.Println("Database query error:", err)
		return 0
	}

	return count
}

func MarkMessagesRead(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Invalid request method", http.StatusMethodNotAllowed)
		return
	}

	var requestData struct {
		SenderID   int `json:"sender_id"`
		ReceiverID int `json:"receiver_id"`
	}

	if err := json.NewDecoder(r.Body).Decode(&requestData); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	query := `
        UPDATE messages 
        SET is_read = 1
        WHERE sender_id = ? AND receiver_id = ? AND is_read = 0;
    `
	_, err := db.Exec(query, requestData.SenderID, requestData.ReceiverID)
	if err != nil {
		http.Error(w, "Failed to mark messages as read", http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusOK)
	fmt.Fprintln(w, "Messages marked as read")
}
