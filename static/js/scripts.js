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
        while (userSidebar.firstChild) {
            userSidebar.removeChild(userSidebar.firstChild);
        }

        // Dynamically create and append users
        users.forEach(user => {
            const isOnline = user.full_name.includes("(Online)");
            const fullName = isOnline ? user.full_name.replace(" (Online)", "") : user.full_name;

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

            // Add event listener for popup
            userElement.addEventListener("click", () => openNotePopup(fullName));

            // Append the user div to the sidebar
            userSidebar.appendChild(userElement);
        });
    } catch (error) {
        console.error("Error fetching users:", error);

        // Clear existing users and show an error message
        const userSidebar = document.getElementById("user-list");
        while (userSidebar.firstChild) {
            userSidebar.removeChild(userSidebar.firstChild);
        }

        const errorMessage = document.createElement("div");
        errorMessage.classList.add("error-message");
        errorMessage.textContent = "Failed to load user list. Please try again later.";
        userSidebar.appendChild(errorMessage);
    }
}

// Function to open the popup
function openNotePopup(userName) {
    // Create a modal overlay
    const modalOverlay = document.createElement("div");
    modalOverlay.classList.add("modal-overlay");

    // Create the popup content
    const modalContent = document.createElement("div");
    modalContent.classList.add("modal-content");
    modalContent.innerHTML = `
        <h3>Notes for ${userName}</h3>
        <textarea placeholder="Write your notes here..." class="note-textarea"></textarea>
        <div class="modal-buttons">
            <button class="save-button">Save</button>
            <button class="close-button">Close</button>
        </div>
    `;

    // Append the modal content to the overlay
    modalOverlay.appendChild(modalContent);
    document.body.appendChild(modalOverlay);

    // Add event listener for close button
    modalContent.querySelector(".close-button").addEventListener("click", () => {
        document.body.removeChild(modalOverlay);
    });

    // Add functionality for the save button
    modalContent.querySelector(".save-button").addEventListener("click", () => {
        const notes = modalContent.querySelector(".note-textarea").value;
        console.log(`Notes for ${userName}:`, notes); // Save the notes or send them to a server
        document.body.removeChild(modalOverlay);
    });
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
    
    
});

function loadOnlineUsers() {
    fetch('/online-users')
        .then(response => {
            if (!response.ok) {
                throw new Error('Failed to fetch online users');
            }
            return response.json();
        })
        .then(users => {
            console.log("Online Users:", users); // Debug log
            const dropdown = document.getElementById('online-users');
            dropdown.innerHTML = '<option value="" disabled selected>Select a user</option>';

            if (users.length === 0) {
                console.log('No online users available'); // Debug log
                return;
            }

            users.forEach(user => {
                const option = document.createElement('option');
                option.value = user.user_id;
                option.textContent = user.username;
                dropdown.appendChild(option);
            });
        })
        .catch(error => {
            console.error('Error fetching online users:', error); // Debug log
        });
}



// Function to get a cookie by name
function getCookie(name) {
    console.log("All cookies:", document.cookie); // Debug log
    const value = `; ${document.cookie}`;
    const parts = value.split(`; ${name}=`);
    if (parts.length === 2) return parts.pop().split(';').shift();
    return null;
}

let socket;

function connectWebSocket() {
    const userID = getCookie("user_id"); // Fetch user_id from cookies
    if (!userID) {
        console.error("User ID not found in cookies. Ensure you are logged in.");
        return;
    }

    const wsUrl = `ws://localhost:8080/ws?user_id=${userID}`;
    console.log('Connecting to WebSocket:', wsUrl); // Debug log

    const socket = new WebSocket(wsUrl);

    socket.onopen = function () {
        console.log('WebSocket connection opened');
    };

    socket.onmessage = function (event) {
        const message = JSON.parse(event.data);
        console.log('Received message:', message);

        const chatHistory = document.getElementById('chat-history');
        if (chatHistory) {
            chatHistory.innerText += `From User ${message.sender_id}: ${message.content}\n`;
        }
    };

    socket.onclose = function () {
        console.log('WebSocket connection closed. Attempting to reconnect...');
        setTimeout(connectWebSocket, 5000); // Reconnect logic
    };

    socket.onerror = function (error) {
        console.error('WebSocket error:', error);
    };
}



// Initialize WebSocket connection on page load
window.onload = function () {
    connectWebSocket();
};





        function sendMessage() {
            const receiverID = document.getElementById('online-users').value;
            const message = document.getElementById('chat-message').value;

            if (!receiverID || !message) {
                alert('Please select a user and write a message.');
                return;
            }

            if (!socket || socket.readyState !== WebSocket.OPEN) {
                alert('WebSocket connection is not open.');
                return;
            }

            socket.send(JSON.stringify({
                receiver_id: parseInt(receiverID, 10),
                content: message
            }));

            document.getElementById('chat-message').value = '';
        }

   