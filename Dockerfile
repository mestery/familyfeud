# Family Feud — static site, served by nginx.
# Build:  docker build -t familyfeud .
# Run:    docker run -p 8080:80 familyfeud
FROM nginx:1.27-alpine

RUN rm -f /usr/share/nginx/html/50x.html /usr/share/nginx/html/index.html

COPY index.html /usr/share/nginx/html/
COPY assets/ /usr/share/nginx/html/assets/
COPY css/ /usr/share/nginx/html/css/
COPY js/ /usr/share/nginx/html/js/

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
