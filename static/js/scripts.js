document.addEventListener("DOMContentLoaded", () => {
    const signUpForm = document.getElementById("signup-form");
    const signInForm = document.getElementById("signin-form");
    const createPostForm = document.getElementById("createPostForm");
    const signUpLink = document.getElementById("switch-to-signup");
    const signInLink = document.getElementById("switch-to-signin");
    const filterButtons = document.querySelectorAll(".filter-button");
    
    // Toggle between Sign-In and Sign-Up forms
    if (signUpLink && signInLink) {
        signUpLink.addEventListener("click", (e) => {
            e.preventDefault();
            signInForm.classList.add("hidden");
            signUpForm.classList.remove("hidden");
        });

        signInLink.addEventListener("click", (e) => {
            e.preventDefault();
            signUpForm.classList.add("hidden");
            signInForm.classList.remove("hidden");
        });
    }

    // Handle Sign-Up Form Submission
    if (signUpForm) {
        signUpForm.addEventListener("submit", async (e) => {
            e.preventDefault();

            const formData = new FormData(signUpForm);
            const payload = Object.fromEntries(formData.entries());

            // Validate age
            if (payload.age) {
                payload.age = parseInt(payload.age, 10);
                if (isNaN(payload.age) || payload.age <= 0) {
                    displayMessage("Please enter a valid age.", "error");
                    return;
                }
            }

            try {
                const response = await fetch("/signup", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(payload),
                });

                const result = await response.json();

                if (result.status === "success") {
                    displayMessage("Sign-Up successful! Redirecting...", "success");
                    connectWebSocket(result.username);
                    setTimeout(() => location.reload(), 1500);
                } else {
                    displayMessage(result.message, "error");
                }
            } catch (error) {
                console.error("Sign-Up Error:", error);
                displayMessage("An error occurred during Sign-Up.", "error");
            }
        });
    }
    
    // Handle Sign-In Form Submission
    if (signInForm) {
    signInForm.addEventListener("submit", async (e) => {
        e.preventDefault();

        const formData = new FormData(signInForm);
        const payload = Object.fromEntries(formData.entries());

        try {
            const response = await fetch("/signin", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(payload),
            });

            const result = await response.json();
            console.log("Sign-In Response:", result); // Debug log

            if (result.status === "success") {
                displayMessage("Login successful! Redirecting...", "success");

                // Use the correct user_id for WebSocket connection
                connectWebSocket(result.user_id);

                setTimeout(() => location.reload(), 1500);
            } else {
                displayMessage(result.message, "error");
            }
        } catch (error) {
            console.error("Sign-In Error:", error); // Debug log
            displayMessage("An error occurred during Sign-In.", "error");
        }
    });
    }

    // Handle Sign-Out
    const signOutForm = document.querySelector("form[action='/signout']");
    if (signOutForm) {
        signOutForm.addEventListener("submit", async (e) => {
            e.preventDefault();

            try {
                const response = await fetch("/signout", { method: "POST" });
                if (response.ok) {
                    displayMessage("Signed out successfully!", "success");
                    setTimeout(() => location.reload(), 1500);
                } else {
                    displayMessage("Sign-out failed.", "error");
                }
            } catch (error) {
                console.error("Sign-Out Error:", error);
                displayMessage("An error occurred during Sign-Out.", "error");
            }
        });
    }




    // Fetch Users
    async function fetchUsers() {
        try {
            const response = await fetch("/fetch-users");
            const users = await response.json();

            const userSidebar = document.getElementById("user-list");

            // Clear existing users
            userSidebar.innerHTML = "";

            // Dynamically create and append users
            users.forEach(user => {
                const isOnline = user.full_name.includes("(Online)");
                const fullName = isOnline ? user.full_name.replace(" (Online)", "") : user.full_name;
                const unRead = user.unread_mes
                // Create the user div
                const userElement = document.createElement("div");
                userElement.classList.add("user");

                // Create the status circle
                const statusCircle = document.createElement("span");
                statusCircle.classList.add("status-circle", isOnline ? "online" : "offline");

                // Create the name element
                const nameElement = document.createElement("span");
                nameElement.textContent = fullName;

                
                // Append the status circle and name to the user div
                userElement.appendChild(statusCircle);
                userElement.appendChild(nameElement);
                if (unRead > 0) {
                    const unreadBadge = document.createElement("span");
                    unreadBadge.classList.add("unread-badge");
                    unreadBadge.textContent = unRead;
                    userElement.appendChild(unreadBadge);
                }
                
                // Add event listener for opening the chat
                userElement.addEventListener("click", async () => {
                    
                    openNotePopup(user.user_id, fullName);
                    // Mark messages as read
                    fetch("/mark-messages-read", {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                        },
                        body: JSON.stringify({
                            sender_id: user.user_id,
                            receiver_id: user.owner_id, 
                        }),
                    })
                    .then(response => {
                        if (!response.ok) {
                            throw new Error("Failed to mark messages as read");
                        }
                        console.log("Messages marked as read");
                        fetchUsers();
                    })
                    .catch(error => console.error("Error:", error));
                });

                // Append the user div to the sidebar
                userSidebar.appendChild(userElement);
            });
        } catch (error) {
            console.error("Error fetching users:", error);
        }
    }


    // Function to open the popup
   // Function to open the popup
async function openNotePopup(userID, userName) {
    const existingPopup = document.querySelector(`.chat-popup[data-user-id="${userID}"]`);
    if (existingPopup) {
        existingPopup.classList.remove("hidden");
        await markMessagesAsRead(userID, getCookie("user_id"));
        return;
    }

    const popup = document.createElement("div");
    popup.classList.add("chat-popup");
    popup.setAttribute("data-user-id", userID);

    popup.innerHTML = `
        <div class="chat-popup-header">
            <h3>Chat with ${userName}</h3>
            <button class="close-popup">X</button>
        </div>
        <div class="chat-popup-messages" id="chat-messages-${userID}" style="overflow-y: auto; height: 300px;"></div>
        <button id="load-more-${userID}" class="load-more hidden">Load More</button>
        <div class="chat-popup-input">
            <input type="text" placeholder="Type your message..." id="chat-input-${userID}">
            <button id="send-message-${userID}">Send</button>
        </div>
    `;

    document.getElementById("chat-popups-container").appendChild(popup);

    popup.querySelector(".close-popup").addEventListener("click", () => {
        popup.remove();
        openPopups.delete(userID);
    });

    const chatMessagesDiv = document.getElementById(`chat-messages-${userID}`);
    const loadMoreButton = document.getElementById(`load-more-${userID}`);
    let messagesLoaded = 0;
    const messagesPerPage = 10;

    async function fetchAndRenderMessages() {
        try {
            const response = await fetch(`/fetch-chat?sender_id=${getCookie("user_id")}&receiver_id=${userID}`);
            let messages = await response.json();

            // Reverse messages to display newest first
            messages.reverse();

            // Load the next set of messages
            const paginatedMessages = messages.slice(messagesLoaded, messagesLoaded + messagesPerPage);

            if (paginatedMessages.length === 0) {
                loadMoreButton.classList.add("hidden");
                return;
            }

            messagesLoaded += paginatedMessages.length;

            paginatedMessages.forEach((msg) => {
                const messageDiv = document.createElement("div");
                messageDiv.classList.add("chat-message", msg.sender_id == getCookie("user_id") ? "sent" : "received");

                // Add content and timestamp
                messageDiv.innerHTML = `
                    <p>${msg.content}</p>
                    <small>${msg.timestamp}</small>
                    ${
                        msg.sender_id == getCookie("user_id") && msg.is_read
                            ? '<span class="read-indicator">✓✓ Read</span>'
                            : ""
                    }
                    ${
                        msg.sender_id == getCookie("user_id") && !msg.is_read
                            ? '<span class="read-indicator">✓ UnRead</span>'
                            : ""
                    }
                `;

                chatMessagesDiv.insertBefore(messageDiv, chatMessagesDiv.firstChild);
            });

            // Show the "Load More" button if there are more messages
            if (messagesLoaded < messages.length) {
                loadMoreButton.classList.remove("hidden");
            } else {
                loadMoreButton.classList.add("hidden");
            }

            // Scroll to the top to show the newest messages
            if (messagesLoaded <= messagesPerPage) {
                chatMessagesDiv.scrollTop = chatMessagesDiv.scrollHeight;
            }
        } catch (error) {
            console.error("Error fetching chat messages:", error);
        }
    }

    // Initial fetch and render of messages
    await fetchAndRenderMessages();

    // Event listener for "Load More" button
    loadMoreButton.addEventListener("click", fetchAndRenderMessages);

    document.getElementById(`send-message-${userID}`).onclick = () => {
        sendChatMessage(userID);
        fetchUsers();
    };

    // Mark messages as read immediately
    await markMessagesAsRead(userID, getCookie("user_id"));
}



    fetchUsers(); // Call the function to populate the user list

    fetchPosts("all");

    // Handle Category Filter
    filterButtons.forEach(button => {
        button.addEventListener("click", () => {
            // Remove active class from all buttons
            filterButtons.forEach(btn => btn.classList.remove("active"));
            // Add active class to the clicked button
            button.classList.add("active");

            // Fetch posts based on selected category
            const selectedCategory = button.dataset.category;
            fetchPosts(selectedCategory);
        });
    });

    // Fetch Posts Function
    async function fetchPosts(category) {
        try {
            // Show loading message while fetching
            const postsContainer = document.getElementById("post-list");
            postsContainer.innerHTML = '<p>Loading posts...</p>';
    
            // Fetch the full page content from the server
            const response = await fetch(`/home?category=${category}`);
            if (!response.ok) throw new Error("Failed to fetch posts.");
    
            // Parse the response HTML
            const html = await response.text();
            const parser = new DOMParser();
            const doc = parser.parseFromString(html, "text/html");
    
            // Extract the #post-list content
            const newPosts = doc.querySelector("#post-list").innerHTML;
    
            // Update only the #post-list div
            postsContainer.innerHTML = newPosts;
            attachToggleCommentsListener();
        } catch (error) {
            console.error("Error fetching posts:", error);
            document.getElementById("post-list").innerHTML = "<p>Error loading posts. Please try again later.</p>";
        }
    }
    


    // Handle Create Post Form Submission
    if (createPostForm) {
        createPostForm.addEventListener("submit", async (e) => {
            e.preventDefault();

            const formData = new FormData(createPostForm);
            const payload = Object.fromEntries(formData.entries());

            if (!payload.content || !payload.category) {
                displayMessage("Please fill in all fields.", "error");
                return;
            }

            try {
                const response = await fetch("/create-post", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(payload),
                });

                const result = await response.json();

                if (result.status === "success") {
                    displayMessage("Post created successfully!", "success");
                    setTimeout(() => location.reload(), 1500);
                } else {
                    displayMessage(result.message, "error");
                }
            } catch (error) {
                console.error("Create Post Error:", error);
                displayMessage("An error occurred while creating the post.", "error");
            }
        });
    }

    // Handle Post and Comment Actions
    document.addEventListener("click", async (e) => {
        const postElement = e.target.closest(".post");
        const commentElement = e.target.closest(".comment");

        // Like Post
        if (e.target.classList.contains("like-post")) {
            const postId = postElement.dataset.postId;
            try {
                const response = await fetch(`/like-post?post_id=${postId}`);
                if (response.ok) {
                    displayMessage("Post like toggled!", "success");
                    setTimeout(() => location.reload(), 500);
                }
            } catch (error) {
                console.error("Like Post Error:", error);
                displayMessage("An error occurred while liking the post.", "error");
            }
        }

        // Delete Post
        if (e.target.classList.contains("delete-post")) {
            const postId = postElement.dataset.postId;
            try {
                const response = await fetch(`/delete-post?post_id=${postId}`, { method: "POST" });
                if (response.ok) {
                    displayMessage("Post deleted!", "success");
                    postElement.remove();
                }
            } catch (error) {
                console.error("Delete Post Error:", error);
                displayMessage("An error occurred while deleting the post.", "error");
            }
        }

        // Like Comment
        if (e.target.classList.contains("like-comment")) {
            const commentId = commentElement.dataset.commentId;
            try {
                const response = await fetch(`/like-comment?comment_id=${commentId}`);
                if (response.ok) {
                    displayMessage("Comment like toggled!", "success");
                    setTimeout(() => location.reload(), 500);
                }
            } catch (error) {
                console.error("Like Comment Error:", error);
                displayMessage("An error occurred while liking the comment.", "error");
            }
        }

        // Delete Comment
        if (e.target.classList.contains("delete-comment")) {
            const commentId = commentElement.dataset.commentId;
            try {
                const response = await fetch(`/delete-comment?comment_id=${commentId}`, { method: "POST" });
                if (response.ok) {
                    displayMessage("Comment deleted!", "success");
                    commentElement.remove();
                }
            } catch (error) {
                console.error("Delete Comment Error:", error);
                displayMessage("An error occurred while deleting the comment.", "error");
            }
        }
    });

    // Add Comment Submission
    document.addEventListener("submit", async (e) => {
        const commentForm = e.target.closest(".comment-form");
        if (commentForm) {
            e.preventDefault();
            const postId = commentForm.querySelector("input[name='post_id']").value;
            const content = commentForm.querySelector("textarea[name='content']").value;

            if (!content) {
                displayMessage("Comment cannot be empty.", "error");
                return;
            }

            try {
                const response = await fetch(`/create-comment`, {
                    method: "POST",
                    headers: { "Content-Type": "application/x-www-form-urlencoded" },
                    body: `post_id=${postId}&content=${encodeURIComponent(content)}`,
                });

                if (response.ok) {
                    displayMessage("Comment added!", "success");
                    setTimeout(() => location.reload(), 500);
                }
            } catch (error) {
                console.error("Create Comment Error:", error);
                displayMessage("An error occurred while adding the comment.", "error");
            }
        }
    });

    // Utility function to display messages dynamically
    function displayMessage(message, type) {
        const messageBox = document.createElement("div");
        messageBox.textContent = message;
        messageBox.className = `message ${type}`; // Use classes for styling: success or error
        document.body.appendChild(messageBox);

        setTimeout(() => {
            messageBox.remove();
        }, 3000); // Remove the message after 3 seconds
    }


    // View Comments button 
    function attachToggleCommentsListener() {
        document.querySelectorAll(".content").forEach((content) => {
            content.addEventListener("click", () => {
                const post = content.closest(".post");
                const commentsSection = post.querySelector(".comments-section");
                if (commentsSection) {
                    commentsSection.classList.toggle("hidden");
                }
            });
        });
    }

    // Initial Toggle Comments Listener Attachment
    attachToggleCommentsListener();
    
    




// Function to get a cookie by name
function getCookie(name) {
    console.log("All cookies:", document.cookie); // Debug log
    const value = `; ${document.cookie}`;
    const parts = value.split(`; ${name}=`);
    if (parts.length === 2) return parts.pop().split(';').shift();
    return null;
}

//let socket;

let socket;

function connectWebSocket() {
    const userID = getCookie("user_id"); // Replace with the actual logic for fetching user ID
    if (!userID) {
        console.error("User ID not found. Ensure the user is logged in.");
        return;
    }

    const wsUrl = `ws://localhost:8080/ws?user_id=${userID}`;
    console.log(`Connecting to WebSocket at ${wsUrl}`);
    socket = new WebSocket(wsUrl);

    socket.onopen = () => console.log("WebSocket connection opened.");

    socket.onmessage = function (event) {
        const message = JSON.parse(event.data);
    
        // Identify the chat window for the sender
        const chatMessagesDiv = document.getElementById(`chat-messages-${message.sender_id}`);
        if (chatMessagesDiv) {
            const messageDiv = document.createElement("div");
            messageDiv.classList.add("chat-message", "received");
    
            // Add content and timestamp
            messageDiv.innerHTML = `
                <p>${message.content}</p>
                <small>${message.timestamp}</small>
                
            `;
    
            chatMessagesDiv.appendChild(messageDiv);
    
            // Scroll to the latest message
            chatMessagesDiv.scrollTop = chatMessagesDiv.scrollHeight;
    
            // Mark messages as read if the popup is open
            markMessagesAsRead(message.sender_id, userID);
        }
    
        // Fetch users to update unread counts
        fetchUsers()
            .then(() => console.log("User list updated"))
            .catch(error => console.error("Error fetching users:", error));
    };
    
    

    socket.onclose = () => console.log("WebSocket connection closed.");

    socket.onerror = (error) => console.error("WebSocket error:", error);
}

// Initialize WebSocket connection on page load
window.onload = connectWebSocket;


async function markMessagesAsRead(senderID) {
    try {
        const receiverID = getCookie("user_id"); // Get the current user's ID
        const payload = { sender_id: senderID, receiver_id: parseInt(receiverID, 10) };

        console.log("Sending payload to mark messages as read:", payload);

        const response = await fetch("/mark-messages-read", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error("Server responded with error:", errorText);
            throw new Error("Failed to mark messages as read.");
        }

        console.log("Messages from user ID", senderID, "marked as read successfully.");
    } catch (error) {
        console.error("Error marking messages as read:", error);
    }
}




function sendChatMessage(receiverID) {
    const messageInput = document.getElementById(`chat-input-${receiverID}`);
    const message = messageInput.value;

    if (!message) {
        alert("Message cannot be empty.");
        return;
    }

    if (!socket || socket.readyState !== WebSocket.OPEN) {
        alert("WebSocket connection is not open.");
        return;
    }

    // Send the message via WebSocket
    socket.send(JSON.stringify({
        receiver_id: receiverID,
        content: message,
    }));

    // Format timestamp for sent message
    const now = new Date();
    const formattedTimestamp = now.toLocaleString("en-IL", {
        timeZone: "Asia/Jerusalem",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    }).replace(",", ""); // Remove the comma in some locales
    //06/01/2025 04:25:12   2025-01-06 04:25
    // 2025-01-06 04:25
    const finalTime = convertDateFormat(formattedTimestamp);

    // Display the message immediately in the chat
    const chatMessagesDiv = document.getElementById(`chat-messages-${receiverID}`);
    const messageDiv = document.createElement("div");
    messageDiv.classList.add("chat-message", "sent");

    messageDiv.innerHTML = `
        <p>${message}</p>
        <small>${finalTime}</small>
    `;

    chatMessagesDiv.appendChild(messageDiv);

    // Scroll to the latest message
    chatMessagesDiv.scrollTop = chatMessagesDiv.scrollHeight;

    // Clear the input field
    messageInput.value = "";
}

function convertDateFormat(dateString) {
    // Split the input into date and time components
    const [datePart, timePart] = dateString.split(" ");

    // Reorder the date part from "DD/MM/YYYY" to "YYYY-MM-DD"
    const [day, month, year] = datePart.split("/");
    const formattedDate = `${year}-${month}-${day}`;

    // Combine the reformatted date with the time
    return `${formattedDate} ${timePart}`;
}



});
