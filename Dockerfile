FROM golang:1.18.1-alpine

ENV GO111MODULE=on
ENV GOPROXY=https://goproxy.cn,direct
ENV GOPRIVATE=*.gitlab.com,git.makeblock.com
ENV GOSUMDB=off